declare module 'gltf-validator' {
  interface Issues {
    numErrors: number;
    numWarnings: number;
    numInfos: number;
    messages: { code: string; message: string; severity: number; pointer?: string }[];
  }
  const validator: {
    validateBytes(data: Uint8Array): Promise<{ issues: Issues; info: Record<string, unknown> }>;
  };
  export default validator;
}
