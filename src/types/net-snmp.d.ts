declare module "net-snmp" {
  export const Version1: number;
  export const Version2c: number;
  export const Version3: number;

  export const SecurityLevel: {
    readonly noAuthNoPriv: number;
    readonly authNoPriv: number;
    readonly authPriv: number;
  };

  export const AuthProtocols: {
    readonly none: number;
    readonly md5: number;
    readonly sha: number;
    readonly sha256: number;
    readonly sha384: number;
    readonly sha512: number;
  };

  export const PrivProtocols: {
    readonly none: number;
    readonly des: number;
    readonly aes: number;
    readonly aes256b: number;
    readonly aes256r: number;
  };

  export const ObjectType: {
    readonly Boolean: number;
    readonly Integer: number;
    readonly OctetString: number;
    readonly Null: number;
    readonly OID: number;
    readonly IpAddress: number;
    readonly Counter: number;
    readonly Gauge: number;
    readonly TimeTicks: number;
    readonly Opaque: number;
    readonly Counter64: number;
    readonly NoSuchObject: number;
    readonly NoSuchInstance: number;
    readonly EndOfMibView: number;
  };

  export type Varbind = {
    oid: string;
    type?: number;
    value?: unknown;
  };

  export type SessionOptions = {
    port?: number;
    retries?: number;
    timeout?: number;
    version?: number;
    transport?: "udp4" | "udp6";
    idBitsSize?: 16 | 32;
  };

  export type SnmpV3User = {
    name: string;
    level: number;
    authProtocol?: number;
    authKey?: string;
    privProtocol?: number;
    privKey?: string;
  };

  export interface Session {
    get(oids: string[], callback: (error: Error | null, varbinds?: Varbind[]) => void): void;
    subtree(
      oid: string,
      maxRepetitions: number,
      feedCallback: (varbinds: Varbind[]) => void,
      doneCallback: (error: Error | null) => void,
    ): void;
    close(): void;
  }

  export function createSession(target: string, community: string, options?: SessionOptions): Session;
  export function createV3Session(target: string, user: SnmpV3User, options?: SessionOptions): Session;
  export function isVarbindError(varbind: Varbind): boolean;
  export function varbindError(varbind: Varbind): string;
}
