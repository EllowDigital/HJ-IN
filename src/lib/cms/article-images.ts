/** Image IDs stay stable when the editor swaps a display URL for the original on save. */
type Block = Record<string, unknown>;
function imageId(node: Block) {
  const value = (node["attrs"] as Block | undefined)?.["mediaId"];
  return node["type"] === "image" && typeof value === "string" ? value : null;
}
export function articleImageIds(blocks: Block[]): string[] {
  return blocks.flatMap((node) => {
    const id = imageId(node);
    return [
      ...(id ? [id] : []),
      ...(Array.isArray(node["content"]) ? articleImageIds(node["content"]) : []),
    ];
  });
}
export function withImageSources(blocks: Block[], urls: ReadonlyMap<string, string>): Block[] {
  return blocks.map((node) => {
    const id = imageId(node);
    if (id) return { ...node, attrs: { ...(node["attrs"] as Block), src: urls.get(id) ?? "" } };
    if (Array.isArray(node["content"]))
      return { ...node, content: withImageSources(node["content"], urls) };
    return node;
  });
}
