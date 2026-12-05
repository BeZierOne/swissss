import { describe, expect, it } from 'vitest';
import { loadSyntheticFixture } from '../core/fixtures';
import {
  buildProjectFromMaterials,
  composeBookProjectVariants,
} from '../core/project';
import { createHeuristicMeasurer } from '../core/typography';
import { createId } from '../core/schema';
import { applyStripDesignSettings, DEFAULT_STRIP_DESIGN_SETTINGS } from '../core/design-settings';
import { planBook } from '../core/book-planner';
import { contentBoxForPage } from '../core/grid';
import { validatePageLayout } from '../core/validation';

describe('book-compose / этап 3', () => {
  it('план книги содержит opener и редакционные слоты', () => {
    const fixture = loadSyntheticFixture();
    const design = applyStripDesignSettings({
      ...DEFAULT_STRIP_DESIGN_SETTINGS,
      facingPages: true,
      allowPosterSpreads: true,
    });
    const project = buildProjectFromMaterials(fixture.title, fixture.materials, fixture.assets, design);
    // Добавим второй смысловой блок с коротким текстом и фото — кандидат в плакат
    const chapter = project.chapters[0];
    const sectionId = createId('sec');
    const imgId = createId('img');
    chapter.blocks.push(
      {
        id: createId('blk'),
        role: 'heading',
        text: 'Плакатный мотив',
        priority: 100,
        chapterId: chapter.id,
        order: 100,
        sectionId,
        sectionTitle: 'Блок 2',
      },
      {
        id: createId('blk'),
        role: 'body',
        text: 'Короткая подпись к плакату.',
        priority: 50,
        chapterId: chapter.id,
        order: 101,
        sectionId,
        sectionTitle: 'Блок 2',
      },
      {
        id: imgId,
        role: 'image',
        assetId: project.assets[0]?.id,
        priority: 80,
        chapterId: chapter.id,
        order: 102,
        sectionId,
        sectionTitle: 'Блок 2',
      },
    );
    const plan = planBook(design, project.chapters, { preferPoster: true });
    expect(plan.slots.length).toBeGreaterThanOrEqual(2);
    expect(plan.slots[0].kind).toBe('chapter-opener');
    expect(plan.facingPages).toBe(true);
  });

  it('длинный контент даёт несколько полос, развороты и полный текст', async () => {
    const fixture = loadSyntheticFixture();
    const design = applyStripDesignSettings({
      ...DEFAULT_STRIP_DESIGN_SETTINGS,
      facingPages: true,
      allowPosterSpreads: true,
      gridPresetId: 'a4-2x4-text',
    });

    // Размножим body, чтобы гарантировать пагинацию
    const materials = fixture.materials.map((m) => {
      if (m.kind === 'text' && m.roleHint === 'body') {
        return {
          ...m,
          text: `${m.text}\n\n${m.text}\n\n${m.text}`,
          sectionId: 'sec_main',
          sectionTitle: 'Блок 1',
        };
      }
      if (m.kind === 'text' && m.roleHint === 'heading') {
        return { ...m, sectionId: 'sec_main', sectionTitle: 'Блок 1' };
      }
      if (m.kind === 'image') {
        return { ...m, sectionId: 'sec_main', sectionTitle: 'Блок 1' };
      }
      return m;
    });

    // Второй блок — короткий, для возможного плаката
    const secondImage = fixture.assets[1];
    if (secondImage) {
      materials.push(
        {
          kind: 'text',
          id: createId('txt'),
          name: 'Заголовок 2',
          text: 'Свет купола',
          roleHint: 'heading',
          sectionId: 'sec_poster',
          sectionTitle: 'Блок 2',
        },
        {
          kind: 'text',
          id: createId('txt'),
          name: 'Текст 2',
          text: 'Краткий акцент на развороте.',
          roleHint: 'body',
          sectionId: 'sec_poster',
          sectionTitle: 'Блок 2',
        },
        {
          kind: 'image',
          id: secondImage.id,
          name: secondImage.name,
          width: secondImage.width,
          height: secondImage.height,
          sourceRef: secondImage.sourceRef,
          dataUrl: secondImage.dataUrl,
          caption: 'Вид на барабан',
          sectionId: 'sec_poster',
          sectionTitle: 'Блок 2',
        },
      );
    }

    const project = buildProjectFromMaterials(fixture.title, materials, fixture.assets, design);
    const result = await composeBookProjectVariants(project, {
      seed: 91,
      variantCount: 2,
      measurer: createHeuristicMeasurer(),
      preferPoster: true,
      maxPages: 40,
    });

    expect(result.versions.length).toBeGreaterThanOrEqual(1);
    const version = result.versions[0];
    expect(version.pages.length).toBeGreaterThanOrEqual(2);
    expect(version.spreads.length).toBeGreaterThanOrEqual(1);

    // Все обязательные изображения
    const imageIds = new Set(
      project.chapters.flatMap((c) =>
        c.blocks.filter((b) => b.role === 'image').map((b) => b.id),
      ),
    );
    const placedImages = new Set(
      version.pages.flatMap((p) =>
        p.blocks.filter((b) => b.styleId === 'image').map((b) => b.contentId),
      ),
    );
    for (const id of imageIds) {
      expect(placedImages.has(id)).toBe(true);
    }

    // Весь body покрыт textRange
    for (const chapter of project.chapters) {
      for (const block of chapter.blocks) {
        if (block.role !== 'body' || !block.text) continue;
        const covered = version.pages
          .flatMap((p) => p.blocks)
          .filter((b) => b.contentId === block.id && b.textRange)
          .reduce((max, b) => Math.max(max, b.textRange![1]), 0);
        expect(covered).toBe(block.text.length);
      }
    }

    // Folio и стороны
    expect(version.pages.every((p) => p.folioNumber != null)).toBe(true);
    expect(version.pages.some((p) => p.side === 'left' || p.side === 'right')).toBe(true);

    for (const page of version.pages) {
      if (page.pageType === 'poster') continue;
      if (page.blocks.length === 0) continue;
      // Поля могли смениться при автовыборе сетки — берём design из результата
      const box = contentBoxForPage(result.project.design, page.side);
      const report = validatePageLayout(page, box);
      expect(report.ok).toBe(true);
    }
  });
});
