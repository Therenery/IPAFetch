interface NodeBuffer extends Uint8Array {
  toString(encoding?: string): string;
}

interface NodeBufferConstructor {
  from(input: string, encoding?: string): NodeBuffer;
  from(input: ArrayBufferLike | ArrayLike<number>): NodeBuffer;
  concat(list: ReadonlyArray<Uint8Array>, totalLength?: number): NodeBuffer;
  byteLength(input: string | Uint8Array, encoding?: string): number;
  isBuffer(value: unknown): value is NodeBuffer;
}

declare var Buffer: NodeBufferConstructor;

declare var process: {
  env: Record<string, string | undefined>;
  argv: string[];
  cwd(): string;
  uptime(): number;
  exit(code?: number): never;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
};

declare module 'node:http' {
  export type IncomingHttpHeaders = Record<string, string | string[] | undefined>;
  export type OutgoingHttpHeader = string | number | ReadonlyArray<string>;
  export type OutgoingHttpHeaders = Record<string, OutgoingHttpHeader | undefined>;

  export interface AddressInfo {
    address: string;
    family: string;
    port: number;
  }

  export interface IncomingMessage {
    method?: string;
    url?: string;
    statusCode?: number;
    headers: IncomingHttpHeaders;
    socket: {
      remoteAddress?: string;
    };
    on(event: 'data', listener: (chunk: NodeBuffer | string) => void): this;
    on(event: 'end' | 'aborted', listener: () => void): this;
    on(event: 'error', listener: (err: Error) => void): this;
    resume(): this;
    destroy(err?: Error): this;
    [Symbol.asyncIterator](): AsyncIterableIterator<NodeBuffer | string>;
  }

  export interface ClientRequest {
    on(event: 'error', listener: (err: Error) => void): this;
    end(): this;
    destroy(err?: Error): this;
  }

  export interface RequestOptions {
    protocol?: string;
    hostname?: string;
    port?: number | string;
    path?: string;
    method?: string;
    headers?: OutgoingHttpHeaders;
    agent?: boolean | unknown;
    lookup?: import('node:net').LookupFunction;
    servername?: string;
    signal?: AbortSignal;
  }

  export function request(
    options: RequestOptions,
    callback?: (res: IncomingMessage) => void
  ): ClientRequest;

  export interface ServerResponse {
    statusCode: number;
    headersSent: boolean;
    writableEnded: boolean;
    setHeader(name: string, value: OutgoingHttpHeader): this;
    getHeader(name: string): string | number | string[] | undefined;
    removeHeader(name: string): void;
    writeHead(statusCode: number, headers?: OutgoingHttpHeaders): this;
    write(chunk: string | Uint8Array, encoding?: string): boolean;
    end(chunk?: string | Uint8Array, encoding?: string): this;
  }

  export interface Server {
    listen(port?: number, host?: string, callback?: () => void): this;
    listen(port?: number, callback?: () => void): this;
    close(callback?: (err?: Error) => void): this;
    address(): string | AddressInfo | null;
    on(event: string, listener: (...args: unknown[]) => void): this;
  }

  export type RequestListener = (
    req: IncomingMessage,
    res: ServerResponse
  ) => void | Promise<void>;

  export function createServer(listener: RequestListener): Server;

  const httpDefault: {
    createServer: typeof createServer;
    request: typeof request;
  };
  export default httpDefault;
}

declare module 'node:https' {
  import type { ClientRequest, IncomingMessage, RequestOptions } from 'node:http';

  export function request(
    options: RequestOptions,
    callback?: (res: IncomingMessage) => void
  ): ClientRequest;

  const httpsDefault: {
    request: typeof request;
  };
  export default httpsDefault;
}

declare module 'node:dns/promises' {
  export interface LookupAddress {
    address: string;
    family: number;
  }

  export function lookup(hostname: string, options: { all: true }): Promise<LookupAddress[]>;
  export function lookup(
    hostname: string,
    options?: { all?: false; family?: number }
  ): Promise<LookupAddress>;
}

declare module 'node:net' {
  export interface LookupOptions {
    family?: number;
    hints?: number;
    all?: boolean;
    verbatim?: boolean;
  }

  export interface LookupOneOptions {
    address: string;
    family: number;
  }

  export type LookupFunction = (
    hostname: string,
    options: LookupOptions,
    callback:
      | ((err: Error | null, address: string, family: number) => void)
      | ((err: Error | null, addresses: LookupOneOptions[]) => void)
  ) => void;

  export function isIP(input: string): 0 | 4 | 6;
  export function isIPv4(input: string): boolean;
  export function isIPv6(input: string): boolean;
}

declare module 'node:fs' {
  export interface Stats {
    isFile(): boolean;
    isDirectory(): boolean;
    size: number;
    mtimeMs: number;
  }

  export function existsSync(p: string): boolean;
  export function statSync(p: string): Stats;
  export function readFileSync(p: string): NodeBuffer;
  export function readFileSync(p: string, encoding: 'utf8' | 'utf-8'): string;
  export function writeFileSync(
    p: string,
    data: string | Uint8Array,
    encoding?: string
  ): void;
  export function mkdirSync(p: string, options?: { recursive?: boolean }): void;
  export function renameSync(oldPath: string, newPath: string): void;
  export function unlinkSync(p: string): void;
}

declare module 'node:path' {
  export const sep: string;
  export function resolve(...paths: string[]): string;
  export function join(...paths: string[]): string;
  export function dirname(p: string): string;
  export function extname(p: string): string;
  export function basename(p: string): string;
  export function relative(from: string, to: string): string;
  export function isAbsolute(p: string): boolean;

  const pathDefault: {
    sep: string;
    resolve: typeof resolve;
    join: typeof join;
    dirname: typeof dirname;
    extname: typeof extname;
    basename: typeof basename;
    relative: typeof relative;
    isAbsolute: typeof isAbsolute;
  };
  export default pathDefault;
}

declare module 'node:url' {
  export function fileURLToPath(url: string | URL): string;
  export function pathToFileURL(p: string): URL;
}

declare module 'node:test' {
  export interface TestContext {
    after(fn: () => void | Promise<void>): void;
    before(fn: () => void | Promise<void>): void;
  }

  export function test(
    name: string,
    fn: (t: TestContext) => void | Promise<void>
  ): void;
  export function describe(name: string, fn: () => void | Promise<void>): void;
  export function it(
    name: string,
    fn: (t: TestContext) => void | Promise<void>
  ): void;
  export function before(fn: () => void | Promise<void>): void;
  export function after(fn: () => void | Promise<void>): void;

  export default test;
}

declare module 'node:assert/strict' {
  interface AssertStatic {
    (value: unknown, message?: string | Error): asserts value;
    ok(value: unknown, message?: string | Error): asserts value;
    equal<T>(actual: unknown, expected: T, message?: string | Error): asserts actual is T;
    notEqual(actual: unknown, expected: unknown, message?: string | Error): void;
    deepEqual<T>(actual: unknown, expected: T, message?: string | Error): asserts actual is T;
    match(value: string, regExp: RegExp, message?: string | Error): void;
    throws(fn: () => unknown, error?: unknown, message?: string | Error): void;
    rejects(
      asyncFn: (() => Promise<unknown>) | Promise<unknown>,
      error?: unknown,
      message?: string | Error
    ): Promise<void>;
  }

  const assert: AssertStatic;
  export default assert;
}
