/** The packed files share one layout: u32 header length, JSON header, then zigzag varint columns (see scripts/die_pack.py). */
export type Column = [name: string, count: number, delta: 0 | 1, bytes: number];

export async function gunzip(url: string) {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`);
  const stream = res.body.pipeThrough(new DecompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function unpack<H extends { columns: Column[] }>(buf: Uint8Array) {
  const n = new DataView(buf.buffer, buf.byteOffset).getUint32(0, true), head: H = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + n)));
  const cols = new Map<string, Int32Array>(); let p = 4 + n;
  for (const [name, count, delta] of head.columns) {
    const out = new Int32Array(count); let prev = 0;
    for (let i = 0; i < count; i++) {
      let z = 0, shift = 0, b: number;
      do { b = buf[p++]; z |= (b & 127) << shift; shift += 7; } while (b & 128);
      const v = z & 1 ? -((z >>> 1) + 1) : z >>> 1;
      out[i] = prev = delta ? prev + v : v;
    }
    cols.set(name, out);
  }
  return { head, cols };
}
