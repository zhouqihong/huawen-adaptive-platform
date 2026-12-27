declare module 'pdf-parse' {
  const parse: (buffer: Buffer, options?: { max?: number }) => Promise<{ text: string; numpages: number }>;
  export default parse;
}
