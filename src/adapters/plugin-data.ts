/// <reference types="@figma/plugin-typings" />

/** Пространство shared plugin data — работает в Desktop-плагине и в MCP host. */
export const SWISSS_DATA_NS = 'swissss';

/**
 * Пишет метаданные на узел.
 * `setPluginData` недоступен в ряде host runtime (в т.ч. Figma MCP) —
 * используем `setSharedPluginData`, с тихим fallback.
 */
export function writeNodeMeta(
  node: BaseNode,
  key: string,
  value: string,
): { mode: 'shared' | 'private' | 'none' } {
  try {
    node.setSharedPluginData(SWISSS_DATA_NS, key, value);
    return { mode: 'shared' };
  } catch {
    // continue
  }
  try {
    node.setPluginData(key, value);
    return { mode: 'private' };
  } catch {
    return { mode: 'none' };
  }
}

export function readNodeMeta(node: BaseNode, key: string): string | null {
  try {
    const shared = node.getSharedPluginData(SWISSS_DATA_NS, key);
    if (shared) return shared;
  } catch {
    // continue
  }
  try {
    const priv = node.getPluginData(key);
    return priv || null;
  } catch {
    return null;
  }
}
