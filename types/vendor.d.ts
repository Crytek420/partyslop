/**
 * Declarations for the few parts of untyped packages we use (instead of extra @types packages).
 */
declare module 'qrcode' {
  interface QRCodeOptions {
    type?: 'svg' | 'utf8' | 'terminal';
    margin?: number;
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
    color?: { dark?: string; light?: string };
  }
  const QRCode: {
    toString(text: string, options?: QRCodeOptions): Promise<string>;
  };
  export default QRCode;
}
