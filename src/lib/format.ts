export function fmtTime(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
export const artists = (a: { name: string }[]) => a.map((x) => x.name).join(', ');
export const cover = (imgs: { url: string }[] | null | undefined, small = false) =>
  imgs?.length ? imgs[small ? imgs.length - 1 : 0].url : undefined;
