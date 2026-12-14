import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

/**
 * 仓库 token 的加解密。
 *
 * 之前 token 是明文存进 `repositories.github_token` 的（schema 注释却写着"加密后的 token"）。
 * 现在用 AES-256-GCM 加密存储，密文带 `enc:v1:` 前缀：
 *   - 密钥来自环境变量 `TOKEN_ENCRYPTION_KEY`（64 位 hex，或任意字符串经 scrypt 派生）；
 *   - 读取时兼容明文，因此老数据不需要停机迁移——同步或启动时会顺手把明文改写成密文；
 *   - 未配置密钥时降级为明文读写并打印一次告警，避免把本地开发环境锁死。
 */

const PREFIX = "enc:v1:";
const SALT = "github-dashboard-token-v1";

let warnedMissingKey = false;

function getKey(): Buffer | null {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw) {
    if (!warnedMissingKey) {
      console.warn(
        "[crypto] TOKEN_ENCRYPTION_KEY 未配置，仓库 token 将以明文存储（仅建议在本地开发时如此）"
      );
      warnedMissingKey = true;
    }
    return null;
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
  return scryptSync(raw, SALT, 32);
}

export function isEncryptedToken(value: string): boolean {
  return value.startsWith(PREFIX);
}

export function encryptToken(plain: string): string {
  if (!plain) return plain;
  if (isEncryptedToken(plain)) return plain;

  const key = getKey();
  if (!key) return plain;

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptToken(stored: string): string {
  if (!stored || !isEncryptedToken(stored)) return stored;

  const key = getKey();
  if (!key) {
    throw new Error("TOKEN_ENCRYPTION_KEY 未配置，无法解密已加密的仓库 token");
  }

  const payload = stored.slice(PREFIX.length);
  const [ivB64, tagB64, dataB64] = payload.split(":");
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error("仓库 token 密文格式不正确");
  }

  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

/** 读取用于 API 的 token：解密后返回明文。 */
export function readToken(stored: string | null | undefined): string {
  return decryptToken(stored ?? "");
}
