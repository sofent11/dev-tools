import { formatJson } from './data/jsonLayout';
import { useCopyToClipboard } from './shared/useCopyToClipboard';
import { runtimeAsset } from './shared/runtimeAssets';
import { useDraftState } from './shared/useDraftState';
import { translateUi as tr, useLocaleRender } from '../../src/i18n/render';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { RefreshCcw, Copy, Check, Lock, Unlock, Info } from 'lucide-react';
import md5 from 'blueimp-md5';
import { Card, CardContent, CardHeader } from '../ui/Card';
import { Button } from '../ui/Button';
import { FieldLabel, Input, Select } from '../ui/ToolUi';
import { loadScriptWithCache } from './shared/cdnCacheManager';
import { RuntimeAssetStatusPanel } from './shared/useRuntimeAsset';
import { notifyToast } from './shared/notifyToast';
import type { RuntimeAssetLoaderState } from './shared/runtimeAssetLoader';
import {
  buildPasswordCharset,
  generateUnbiasedPassword,
} from './security/passwordCore';

export { buildPasswordCharset, generateUnbiasedPassword } from './security/passwordCore';

type SecurityOperationStatus = 'idle' | 'validating' | 'running' | 'success' | 'error';

const getErrorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

const SecurityStatusPanel: React.FC<{
  status: SecurityOperationStatus;
  message: string;
}> = ({ status, message }) => {
  useLocaleRender();
  if (!message || status === 'idle') return null;

  const styles = status === 'error'
    ? 'border-rose-200 bg-rose-50 text-rose-700'
    : status === 'success'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
      : 'border-blue-200 bg-blue-50 text-blue-700';

  return (
    <div className={`rounded-xl border p-3 text-xs leading-5 ${styles}`}>
      {tr(message)}
    </div>
  );
};

interface ZxcvbnResult {
  score: 0 | 1 | 2 | 3 | 4;
  guesses_log10?: number;
  crack_times_display?: {
    online_no_throttling_10_guesses_per_second?: string;
    offline_fast_hashing_1e10_per_second?: string;
  };
  feedback?: {
    warning?: string;
    suggestions: string[];
  };
}

type ZxcvbnFn = (password: string) => ZxcvbnResult;

type OpenPgpKeyTypeOptions =
  | { type: 'ecc'; curve: string; userIDs: Array<{ name: string; email: string }>; passphrase: string }
  | { type: 'rsa'; rsaBits: number; userIDs: Array<{ name: string; email: string }>; passphrase: string };

interface OpenPgpApi {
  generateKey(options: OpenPgpKeyTypeOptions): Promise<{ privateKey: string; publicKey: string }>;
  createMessage(options: { text: string }): Promise<unknown>;
  readKey(options: { armoredKey: string }): Promise<unknown>;
  readPrivateKey(options: { armoredKey: string }): Promise<unknown>;
  readMessage(options: { armoredMessage: string }): Promise<unknown>;
  readSignature(options: { armoredSignature: string }): Promise<unknown>;
  decryptKey(options: { privateKey: unknown; passphrase: string }): Promise<unknown>;
  encrypt(options: { message: unknown; encryptionKeys: unknown }): Promise<string>;
  decrypt(options: { message: unknown; decryptionKeys: unknown }): Promise<{ data: string }>;
  sign(options: { message: unknown; signingKeys: unknown; detached: true }): Promise<string>;
  verify(options: { message: unknown; signature: unknown; verificationKeys: unknown }): Promise<{
    signatures: Array<{ verified: Promise<boolean> }>;
  }>;
}

interface Sm2KeyPair {
  privateKey: string;
  publicKey: string;
}

interface SmCryptoOptions {
  mode: 'ecb' | 'cbc';
  padding: 'pkcs7';
  iv?: string;
}

interface SmCryptoApi {
  sm2?: {
    generateKeyPairHex(): Sm2KeyPair;
    doEncrypt(plainText: string, publicKey: string, mode: 1): string;
    doDecrypt(cipherText: string, privateKey: string, mode: 1): string;
    doSignature(plainText: string, privateKey: string, options: { hash: boolean; der: boolean }): string;
    doVerifySignature(plainText: string, signature: string, publicKey: string, options: { hash: boolean; der: boolean }): boolean;
  };
  sm3?: (input: string) => string;
  sm4?: {
    encrypt(plainText: string, key: string, options: SmCryptoOptions): string;
    decrypt(cipherText: string, key: string, options: SmCryptoOptions): string;
  };
}

type CryptoWindow = Window & {
  zxcvbn?: ZxcvbnFn;
  openpgp?: OpenPgpApi;
  smCrypto?: SmCryptoApi;
};

const cryptoWindow = () => window as CryptoWindow;

// --- JWT Tool ---
// --- JWT Tool ---
const base64UrlEncode = (str: string): string => {
  const base64 = window.btoa(unescape(encodeURIComponent(str)));
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
};

export const JwtTool: React.FC = () => {
  useLocaleRender();
  const [token, setToken] = useState('');
  const [secretKey, setSecretKey] = useState('secret');
  const [verificationResult, setVerificationResult] = useState<'unchecked' | 'valid' | 'invalid' | 'error'>('unchecked');
  const [crackedKey, setCrackedKey] = useState<string | null>(null);
  const [isAuditing, setIsAuditing] = useState(false);
  const [auditProgress, setAuditProgress] = useState(0);
  const [auditMessage, setAuditMessage] = useState('');
  const [customDictionary, setCustomDictionary] = useState('');
  const auditWorkerRef = useRef<Worker | null>(null);

  const [headerInput, setHeaderInput] = useState('{\n  "alg": "HS256",\n  "typ": "JWT"\n}');
  const [payloadInput, setPayloadInput] = useState('{\n  "sub": "1234567890",\n  "name": "John Doe",\n  "iat": 1516239022\n}');
  const inputSnapshotRef = useRef('');
  inputSnapshotRef.current = JSON.stringify([token, secretKey, headerInput, payloadInput]);

  // Derived state during render
  let claims: { label: string; value: string }[] = [];
  let headerObj: Record<string, unknown> | null = null;
  let payloadObj: Record<string, unknown> | null = null;
  let parseError: string | null = null;

  try {
    headerObj = JSON.parse(headerInput);
    payloadObj = JSON.parse(payloadInput);

    const toDate = (value: unknown) => typeof value === 'number' ? new Date(value * 1000).toLocaleString() : '';
    if (payloadObj) {
      claims = [
        payloadObj.iss ? { label: 'Issuer (iss)', value: String(payloadObj.iss) } : null,
        payloadObj.sub ? { label: 'Subject (sub)', value: String(payloadObj.sub) } : null,
        payloadObj.aud ? { label: 'Audience (aud)', value: Array.isArray(payloadObj.aud) ? payloadObj.aud.map(String).join(', ') : String(payloadObj.aud) } : null,
        payloadObj.iat ? { label: 'Issued At (iat)', value: toDate(payloadObj.iat) } : null,
        payloadObj.nbf ? { label: 'Not Before (nbf)', value: toDate(payloadObj.nbf) } : null,
        typeof payloadObj.exp === 'number' ? { label: 'Expires At (exp)', value: `${toDate(payloadObj.exp)}${Date.now() > payloadObj.exp * 1000 ? '（已过期 ⚠️）' : '（未过期 🟢）'}` } : null,
      ].filter(Boolean) as { label: string; value: string }[];
    }
  } catch {
    parseError = "JSON 格式解析失败，请检查语法";
  }

  // Update editors when a token is pasted
  useEffect(() => {
    if (!token) return;
    try {
      const parts = token.split('.');
      if (parts.length !== 3) return;

      const decode = (str: string) => {
        const base64 = str.replace(/-/g, '+').replace(/_/g, '/');
        const json = decodeURIComponent(atob(base64).split('').map(c => {
            return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
        }).join(''));
        return formatJson(json, 2);
      };

      setHeaderInput(decode(parts[0]));
      setPayloadInput(decode(parts[1]));
    } catch {
      // ignore invalid tokens pasted in Encoded field
    }
  }, [token]);

  // Handle local signature verification
  const handleVerify = async () => {
    if (!token || !secretKey) return;
    const snapshot = inputSnapshotRef.current;
    try {
      const parts = token.split('.');
      if (parts.length !== 3) {
        setVerificationResult('invalid');
        return;
      }
      if (JSON.parse(atob(parts[0].replace(/-/g, '+').replace(/_/g, '/'))).alg !== 'HS256') throw new Error(tr('本地签名验证仅支持 HS256。'));
      const enc = new TextEncoder();
      const keyData = enc.encode(secretKey);
      const cryptoKey = await window.crypto.subtle.importKey(
        "raw",
        keyData,
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["verify"]
      );

      const messageData = enc.encode(`${parts[0]}.${parts[1]}`);
      const signatureBase64Url = parts[2];
      const signatureBase64 = signatureBase64Url.replace(/-/g, '+').replace(/_/g, '/');

      const paddedBase64 = signatureBase64.padEnd(signatureBase64.length + (4 - signatureBase64.length % 4) % 4, '=');
      const signatureBinary = atob(paddedBase64);
      const signatureBytes = new Uint8Array(signatureBinary.length);
      for (let i = 0; i < signatureBinary.length; i++) {
        signatureBytes[i] = signatureBinary.charCodeAt(i);
      }

      const isValid = await window.crypto.subtle.verify(
        "HMAC",
        cryptoKey,
        signatureBytes,
        messageData
      );

      if (inputSnapshotRef.current === snapshot) setVerificationResult(isValid ? 'valid' : 'invalid');
    } catch (e) {
      console.error(e);
      if (inputSnapshotRef.current === snapshot) setVerificationResult('error');
    }
  };

  // Re-sign edited Header and Payload to forge/generate JWT
  const handleSignToken = async () => {
    const snapshot = inputSnapshotRef.current;
    try {
      if (parseError) {
        notifyToast({ title: 'JWT 解析失败', description: parseError, tone: 'error' });
        return;
      }
      if (headerObj?.alg !== 'HS256') throw new Error(tr('本地签名调试仅支持 HS256，请将 Header alg 设置为 HS256。'));
      const headerB64 = base64UrlEncode(JSON.stringify(headerObj));
      const payloadB64 = base64UrlEncode(JSON.stringify(payloadObj));

      const enc = new TextEncoder();
      const messageData = enc.encode(`${headerB64}.${payloadB64}`);
      const keyData = enc.encode(secretKey || 'secret');

      const cryptoKey = await window.crypto.subtle.importKey(
        "raw",
        keyData,
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
      );

      const signature = await window.crypto.subtle.sign("HMAC", cryptoKey, messageData);
      const signatureBytes = new Uint8Array(signature);

      let signatureBinary = '';
      for (let i = 0; i < signatureBytes.byteLength; i++) {
        signatureBinary += String.fromCharCode(signatureBytes[i]);
      }
      const signatureB64Url = window.btoa(signatureBinary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');

      const newToken = `${headerB64}.${payloadB64}.${signatureB64Url}`;
      if (inputSnapshotRef.current !== snapshot) return;
      setToken(newToken);
      setVerificationResult('valid');
    } catch (err) {
      notifyToast({ title: '签名签署失败', description: getErrorMessage(err), tone: 'error' });
    }
  };

  useEffect(() => () => {
    auditWorkerRef.current?.terminate();
  }, []);

  // Weak Secret Brute-forcer
  const handleBruteForce = async () => {
    if (!token) return;
    setIsAuditing(true);
    setCrackedKey(null);
    setAuditProgress(0);
    setAuditMessage('正在启动本地 Worker...');

    const dictionary = Array.from(new Set([
      'secret', '123456', 'admin', 'development', 'jwt',
      '12345678', 'password', 'key', 'test', 'demo',
      'config', 'root', 'security', 'welcome', 'auth',
      'secretkey', 'mysecret', '1234567890',
      ...customDictionary.split(/\r?\n/).map(item => item.trim()).filter(Boolean),
    ]));

    try {
      const parts = token.split('.');
      if (parts.length !== 3) throw new Error("无效的 JWT 格式");
      if (JSON.parse(atob(parts[0].replace(/-/g, '+').replace(/_/g, '/'))).alg !== 'HS256') throw new Error(tr('本地字典审计仅支持 HS256。'));
      auditWorkerRef.current?.terminate();
      const workerUrl = URL.createObjectURL(new Blob([`
        const toBytes = (base64Url) => {
          const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
          const padded = base64.padEnd(base64.length + (4 - base64.length % 4) % 4, '=');
          const binary = atob(padded);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          return bytes;
        };
        self.onmessage = async (event) => {
          const { token, dictionary } = event.data;
          const parts = token.split('.');
          const enc = new TextEncoder();
          const messageData = enc.encode(parts[0] + '.' + parts[1]);
          const signatureBytes = toBytes(parts[2]);
          for (let i = 0; i < dictionary.length; i++) {
            const secret = dictionary[i];
            const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
            const ok = await crypto.subtle.verify('HMAC', key, signatureBytes, messageData);
            if (ok) {
              self.postMessage({ type: 'found', secret, checked: i + 1, total: dictionary.length });
              return;
            }
            if (i % 5 === 0 || i === dictionary.length - 1) {
              self.postMessage({ type: 'progress', checked: i + 1, total: dictionary.length });
            }
          }
          self.postMessage({ type: 'done', checked: dictionary.length, total: dictionary.length });
        };
      `], { type: 'text/javascript' }));
      const worker = new Worker(workerUrl);
      URL.revokeObjectURL(workerUrl);
      auditWorkerRef.current = worker;
      worker.onmessage = (event: MessageEvent<{ type: 'progress' | 'found' | 'done'; secret?: string; checked: number; total: number }>) => {
        const percent = Math.round((event.data.checked / event.data.total) * 100);
        setAuditProgress(percent);
        setAuditMessage(`已检查 ${event.data.checked}/${event.data.total} 个候选密钥`);
        if (event.data.type === 'found') {
          setCrackedKey(event.data.secret || null);
          setSecretKey(event.data.secret || '');
          setVerificationResult('valid');
          setIsAuditing(false);
          worker.terminate();
          auditWorkerRef.current = null;
        }
        if (event.data.type === 'done') {
          setIsAuditing(false);
          setAuditMessage(`未在 ${event.data.total} 个候选密钥中发现弱密钥。`);
          worker.terminate();
          auditWorkerRef.current = null;
        }
      };
      worker.onerror = event => {
        setIsAuditing(false);
        setAuditMessage(event.message || 'Worker 执行失败');
        worker.terminate();
        auditWorkerRef.current = null;
      };
      worker.postMessage({ token, dictionary });
    } catch (e) {
      const message = getErrorMessage(e);
      setAuditMessage(`审计失败: ${message}`);
      notifyToast({ title: 'JWT 审计失败', description: message, tone: 'error' });
      setIsAuditing(false);
    }
  };

  const cancelBruteForce = () => {
    auditWorkerRef.current?.terminate();
    auditWorkerRef.current = null;
    setIsAuditing(false);
    setAuditMessage('已取消本地字典审计。');
  };

  useEffect(() => {
    setVerificationResult('unchecked');
    setCrackedKey(null);
    auditWorkerRef.current?.terminate();
    auditWorkerRef.current = null;
    setIsAuditing(false);
    setAuditMessage('');
  }, [token, secretKey, headerInput, payloadInput]);

  return (
    <Card className="h-full flex flex-col">
      <CardHeader title={tr("JWT 解析与签名调试")} description={tr("先查看 Header、Payload 与时间声明，再按需验证签名或编辑后重签。")} />
      <CardContent className="flex-1 overflow-auto space-y-6">
        <div>
          <label htmlFor="jwt-token" className="block text-sm font-medium text-slate-700 dark:text-slate-350 mb-1">{tr("Encoded Token (输入或由下方 re-sign 实时生成)")}</label>
          <textarea id="jwt-token"
            className="w-full h-24 p-3 font-mono text-sm bg-slate-50 border border-slate-200 rounded-lg resize-none focus:outline-none focus:ring-2 dark:bg-slate-900 dark:text-slate-100 border-slate-200 focus:ring-primary-200"
            placeholder="eyJh..."
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          {parseError && <p className="text-red-500 text-xs mt-1">{parseError}</p>}
        </div>

        {/* Dynamic Security Alarms */}
        {token && (
          <div className="space-y-2.5">
            {headerObj?.alg === 'none' && (
              <div className="status-error p-3 text-xs leading-5">
                🔴 <b>{tr("高危安全警告：")}</b>{tr("此 Token 显式设置了")}<code>alg: &apos;none&apos;</code> {tr("签名算法！这意味着任意恶意客户端均可在不提供签名的情况下随意篡改并绕过验证。")}</div>
            )}

            {crackedKey && (
              <div className="status-error p-3 text-xs leading-5">
                🔴 <b>{tr("高危安全警告：")}</b>{tr("此 Token 使用了被字典破解出的极弱公共密钥：")}<span className="font-mono bg-red-100 dark:bg-red-950 font-bold px-2 py-0.5 rounded text-red-700 dark:text-red-400">{crackedKey}</span>！
              </div>
            )}

            {payloadObj && !payloadObj.exp && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                🟡 <b>{tr("安全防范建议：")}</b>{tr("该 Token 的 Payload 缺失了")}<code>exp</code> {tr("(Expiration Time 过期时间) 声明，缺少 exp 使得凭据永久有效。")}</div>
            )}

            {secretKey && secretKey.length < 32 && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-xs leading-5 text-indigo-850">
                🔵 <b>{tr("密钥强度审计：")}</b>{tr("当前验证密钥长度为")}{secretKey.length} {tr("位。根据 RFC-7518 标准，HMAC-SHA256 密钥应至少为")}<b>{tr("32 字符 (256 bits)")}</b>。
              </div>
            )}
          </div>
        )}

        {/* Editable Headers & Payload */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="jwt-header" className="block text-sm font-medium text-slate-700 dark:text-slate-350 mb-1">{tr("Header (可在此处直接修改 JSON 并重签)")}</label>
            <textarea id="jwt-header"
              className="w-full h-48 p-3 font-mono text-xs bg-slate-900 text-green-400 rounded-lg overflow-auto border border-slate-700 focus:outline-none focus:border-green-500 resize-none leading-relaxed"
              value={headerInput}
              onChange={e => setHeaderInput(e.target.value)}
            />
          </div>
          <div>
             <label htmlFor="jwt-payload" className="block text-sm font-medium text-slate-700 dark:text-slate-350 mb-1">{tr("Payload (可在此处直接修改 JSON 并重签)")}</label>
             <textarea id="jwt-payload"
              className="w-full h-48 p-3 font-mono text-xs bg-slate-900 text-blue-400 rounded-lg overflow-auto border border-slate-700 focus:outline-none focus:border-blue-500 resize-none leading-relaxed"
              value={payloadInput}
              onChange={e => setPayloadInput(e.target.value)}
            />
          </div>
        </div>

        {claims.length > 0 && (
          <div className="tool-panel grid gap-3 p-4 md:grid-cols-2">
            {claims.map(claim => (
              <div key={claim.label}>
                <div className="text-xs font-semibold uppercase text-slate-500">{claim.label}</div>
                <div className="break-all text-sm text-slate-900 dark:text-slate-100 font-mono mt-0.5">{claim.value}</div>
              </div>
            ))}
          </div>
        )}
        {/* Verification Board Card */}
        <details className="tool-panel p-4"><summary className="cursor-pointer text-sm font-semibold text-slate-700">{tr("验证签名与编辑重签")}</summary><div className="space-y-4 mt-4">
          <h4 className="text-xs font-bold text-slate-700 dark:text-slate-350 uppercase tracking-wider">{tr("签名调试")}</h4>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
            <div>
              <FieldLabel>{tr("签名与验证密钥 (HMAC Secret Key)")}</FieldLabel>
              <Input
                className="font-mono text-sm"
                type="text"
                placeholder="Secret key..."
                value={secretKey}
                onChange={e => setSecretKey(e.target.value)}
              />
            </div>

            <div className="flex gap-2 flex-wrap">
              <Button onClick={handleSignToken}>
                {tr("一键重签 & 生成 Token")}</Button>
              <Button variant="secondary" onClick={handleVerify} disabled={!secretKey || !token}>
                {tr("验证签名")}</Button>
              <Button variant="secondary" onClick={handleBruteForce} disabled={!token} isLoading={isAuditing}>
                {tr("弱密钥审计碰撞")}</Button>
              {isAuditing && (
                <Button variant="ghost" onClick={cancelBruteForce}>
                  {tr("取消审计")}</Button>
              )}
            </div>
          </div>

          <details className="tool-panel p-3" open={isAuditing || undefined}><summary className="cursor-pointer text-xs font-semibold mb-3">{tr("高级：本地弱密钥字典审计")}</summary><div className="grid gap-3 md:grid-cols-[1fr_16rem]">
            <div>
              <FieldLabel>{tr("自定义弱密钥字典（每行一个，仅在本地 Worker 中运行）")}</FieldLabel>
              <textarea
                className="mt-1 h-20 w-full resize-none rounded-lg border border-slate-200 bg-slate-50 p-2 font-mono text-xs outline-none focus:ring-2 focus:ring-primary-500/20 dark:border-slate-800 dark:bg-slate-900"
                placeholder="company-secret&#10;staging-key"
                value={customDictionary}
                onChange={event => setCustomDictionary(event.target.value)}
              />
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="font-bold text-slate-700 dark:text-slate-200">{tr("审计进度")}</div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div className="h-full bg-primary-600 transition-all" style={{ width: `${auditProgress}%` }} />
              </div>
              <div className="mt-2 text-slate-500">{auditMessage || tr('尚未开始。')}</div>
            </div>
          </div>

          </details>
          {verificationResult === 'valid' && (
            <div className="p-3 text-xs leading-5 bg-emerald-50 text-emerald-800 rounded-lg border border-emerald-200 font-bold flex items-center gap-2">
              {tr("🟢 签名验证成功！在本地算力下基于当前密钥对 Token 的完整性校验通过。")}</div>
          )}

          {verificationResult === 'invalid' && (
            <div className="p-3 text-xs leading-5 bg-red-50 text-red-800 rounded-lg border border-red-200 font-bold flex items-center gap-2">
              {tr("🔴 签名校验失败！签名不匹配，Token 曾被非法篡改或您输入的密钥不正确。")}</div>
          )}

          {verificationResult === 'error' && (
            <div className="p-3 text-xs leading-5 bg-amber-50 text-amber-800 rounded-lg border border-amber-200 flex items-center gap-2">
              {tr("⚠️ 本地校验过程中遇到错误，可能是算法不属于 HMAC-SHA256 导致。")}</div>
          )}
        </div></details>

      </CardContent>
    </Card>
  );
};

// --- UUID Tool ---
export const UuidTool: React.FC = () => {
  useLocaleRender();
  // Lazy init to avoid useEffect
  const [count, setCount] = useState(5);
  const [uppercase, setUppercase] = useState(false);
  const [hyphenated, setHyphenated] = useState(true);
  const [uuids, setUuids] = useState<string[]>(() => Array.from({ length: 5 }, () => crypto.randomUUID()));
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const formatUuid = useCallback((uuid: string) => {
    const next = hyphenated ? uuid : uuid.replace(/-/g, '');
    return uppercase ? next.toUpperCase() : next.toLowerCase();
  }, [hyphenated, uppercase]);

  const generate = () => {
    const safeCount = Math.min(100, Math.max(1, Number.isFinite(count) ? Math.trunc(count) : 1));
    setCount(safeCount);
    const newUuids = Array.from({ length: safeCount }, () => crypto.randomUUID());
    setUuids(newUuids);
  };

  const copyToClipboard = async (text: string, index: number) => {
    try { await navigator.clipboard.writeText(text); } catch (error) { notifyToast({ title: tr('复制失败'), description: getErrorMessage(error), tone: 'error' }); return; }
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 1500);
  };

  return (
    <Card className="h-full flex flex-col">
      <CardHeader
        title={tr("UUID 生成器")}
        description={tr("批量生成随机 Version 4 UUIDs。")}
        actions={
           <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => copyToClipboard(uuids.map(formatUuid).join('\n'), -1)} icon={copiedIndex === -1 ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}>{tr("复制全部")}</Button><Button size="sm" onClick={generate} icon={<RefreshCcw className="w-4 h-4" />}>{tr("重新生成")}</Button></div>
        }
      />
      <CardContent className="flex-1 overflow-auto space-y-4">
        <div className="tool-panel flex flex-wrap items-center gap-4 p-4">
            <label htmlFor="uuid-count" className="text-sm font-medium text-slate-700">{tr("数量:")}</label>
            <input id="uuid-count"
              type="number"
              min="1"
              max="100"
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-20 p-2 text-sm border border-slate-200 rounded-md"
            />
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={hyphenated} onChange={event => setHyphenated(event.target.checked)} />
              {tr("带连字符")}</label>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={uppercase} onChange={event => setUppercase(event.target.checked)} />
              {tr("大写")}</label>
        </div>
        <div className="flex flex-wrap gap-2">{[1, 5, 20, 50].map(value => <Button key={value} size="sm" variant={count === value ? 'primary' : 'secondary'} onClick={() => setCount(value)}>{value}</Button>)}</div>
        <div className="text-xs text-slate-500">{tr("已生成：")}{uuids.length}{tr("· 修改格式即时生效，修改数量后重新生成")}</div>
        <div className="space-y-2">
          {uuids.map((uuid, idx) => (
            <div key={idx} className="tool-panel group flex items-center gap-2 p-3 transition-colors hover:border-primary-200">
              <code className="flex-1 break-all font-mono text-slate-700">{formatUuid(uuid)}</code>
              <Button title={tr('复制') + ' UUID ' + (idx + 1)}
                variant="ghost"
                size="sm"
                onClick={() => copyToClipboard(formatUuid(uuid), idx)}
                className="text-slate-400 transition-colors"
              >
                {copiedIndex === idx ? <Check className="w-4 h-4 text-green-600"/> : <Copy className="w-4 h-4"/>}
              </Button>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
};

// --- Hash Tool ---
export const HashTool: React.FC = () => {
  useLocaleRender();
  const [input, setInput] = useDraftState("components/tools/SecurityTools.tsx:HashTool:input", '');
  const [hashes, setHashes] = useState({ md5: '', sha1: '', sha256: '', sha512: '' });

  useEffect(() => {
    let active = true;
    const generateHashes = async () => {
      if (!input) {
        setHashes({ md5: '', sha1: '', sha256: '', sha512: '' });
        return;
      }
      const msgBuffer = new TextEncoder().encode(input);

      const hashBufferSHA1 = await crypto.subtle.digest('SHA-1', msgBuffer);
      const hashArraySHA1 = Array.from(new Uint8Array(hashBufferSHA1));
      const hashHexSHA1 = hashArraySHA1.map(b => b.toString(16).padStart(2, '0')).join('');

      const hashBufferSHA256 = await crypto.subtle.digest('SHA-256', msgBuffer);
      const hashArraySHA256 = Array.from(new Uint8Array(hashBufferSHA256));
      const hashHexSHA256 = hashArraySHA256.map(b => b.toString(16).padStart(2, '0')).join('');

      const hashBufferSHA512 = await crypto.subtle.digest('SHA-512', msgBuffer);
      const hashArraySHA512 = Array.from(new Uint8Array(hashBufferSHA512));
      const hashHexSHA512 = hashArraySHA512.map(b => b.toString(16).padStart(2, '0')).join('');

      if (active) setHashes({ md5: md5(input), sha1: hashHexSHA1, sha256: hashHexSHA256, sha512: hashHexSHA512 });
    };

    void generateHashes();
    return () => { active = false; };
  }, [input]);

  const CopyRow = ({ label, val }: { label: string, val: string }) => {
  useLocaleRender();
     const [c, setC] = useState(false);
     const doCopy = async () => {
        try { await navigator.clipboard.writeText(val); } catch (error) { notifyToast({ title: tr('复制失败'), description: getErrorMessage(error), tone: 'error' }); return; }
        setC(true);
        setTimeout(() => setC(false), 2000);
     }
     return (
        <div className="space-y-1">
            <div className="flex justify-between items-end">
                <label className="text-xs font-semibold text-slate-500 uppercase">{label}</label>
                <button disabled={!val} onClick={doCopy} className="min-h-8 px-2 rounded hover:bg-slate-100 disabled:opacity-40 text-xs text-primary-600 hover:text-primary-800 flex items-center gap-1">
                    {c ? <><Check className="w-3 h-3"/>{tr("已复制")}</> : <><Copy className="w-3 h-3"/>{tr("复制")}</>}
                </button>
            </div>
            <div className="tool-panel break-all p-3 font-mono text-sm text-slate-800">
                {val || '...'}
            </div>
        </div>
     )
  }

  return (
    <Card className="h-full flex flex-col">
      <CardHeader title={tr("Hash 生成器")} description={tr("生成文本的 MD5、SHA1、SHA256、SHA512 哈希值。")} />
      <CardContent className="flex-1 grid gap-5 overflow-auto lg:grid-cols-2">
        <div className="space-y-3">
          <label htmlFor="hash-text" className="block text-sm font-medium text-slate-700 mb-1">{tr("输入文本")}</label>
          <textarea id="hash-text"
            className="w-full min-h-64 p-3 font-mono text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-200 resize-y"
            placeholder={tr("在此输入...")}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <p className="text-xs text-slate-500">{new TextEncoder().encode(input).length}{tr("bytes · UTF-8 · 实时计算")}</p>
        </div>
        <div className="space-y-4">
            <CopyRow label="SHA-256" val={hashes.sha256} />
            <CopyRow label="SHA-512" val={hashes.sha512} />
            <details className="tool-panel p-4"><summary className="cursor-pointer text-xs font-semibold text-slate-500">{tr("兼容算法 · MD5 / SHA-1")}</summary><div className="space-y-4 mt-4"><CopyRow label="MD5" val={hashes.md5} /><CopyRow label="SHA-1" val={hashes.sha1} /><div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">{tr("MD5 仅适合兼容校验场景，不应用于密码存储或安全签名。")}</div></div></details>
        </div>
      </CardContent>
    </Card>
  );
};

// --- HMAC Tool ---
export const HmacTool: React.FC = () => {
  useLocaleRender();
  const [input, setInput] = useDraftState("components/tools/SecurityTools.tsx:HmacTool:input", '');
  const [secret, setSecret] = useState('');
  const [hmac, setHmac] = useState('');
  const { copied, copy } = useCopyToClipboard();

  useEffect(() => {
    let active = true;
    const generateHmac = async () => {
        if (!input || !secret) {
            setHmac('');
            return;
        }
        try {
            const encoder = new TextEncoder();
            const keyData = encoder.encode(secret);
            const key = await crypto.subtle.importKey(
                "raw", keyData, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
            );
            const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(input));
            const hashArray = Array.from(new Uint8Array(signature));
            const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
            if (active) setHmac(hashHex);
        } catch (e) {
            console.error(e);
            if (active) setHmac('Error calculating HMAC');
        }
    };
    void generateHmac();
    return () => { active = false; };
  }, [input, secret]);

  return (
     <Card className="h-full flex flex-col">
         <CardHeader title={tr("HMAC-SHA256 计算")} description={tr("输入消息和密钥，即时生成十六进制签名。")} />
         <CardContent className="grid gap-5 overflow-auto lg:grid-cols-2">
            <div className="tool-panel p-4 space-y-4"><div>
                <label htmlFor="hmac-secret" className="block text-sm font-medium text-slate-700 mb-1">Secret Key</label>
                <input id="hmac-secret"
                    className="w-full p-2 border rounded"
                    value={secret}
                    onChange={e => setSecret(e.target.value)}
                    placeholder="Secret key..."
                />
            </div>
            <div>
                <label htmlFor="hmac-message" className="block text-sm font-medium text-slate-700 mb-1">Message</label>
                <textarea id="hmac-message"
                    className="w-full h-24 p-2 border rounded resize-none"
                    value={input}
                    onChange={e => setInput(e.target.value)}
                    placeholder="Message to sign..."
                />
            </div>
            </div><div className="tool-panel p-4 space-y-3">
                 <label htmlFor="hmac-result" className="block text-sm font-medium text-slate-700 mb-1">HMAC-SHA256</label>
                 <div className="relative">
                     <textarea id="hmac-result"
                        readOnly
                        className="w-full h-24 p-2 pr-14 bg-slate-100 border rounded resize-none text-slate-700 font-mono"
                        value={hmac}
                        placeholder={tr("输入消息与密钥后，签名会在这里显示。")}
                     />
                     <Button title={tr('复制') + ' HMAC-SHA256'}
                        size="sm"
                        variant="ghost"
                        className="absolute top-2 right-2"
                        onClick={() => copy(hmac)}
                        disabled={!hmac}
                    >
                        {copied ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                    </Button>
                 </div>
            </div>
         </CardContent>
     </Card>
  );
}

// --- Password Generator Tool & Real-Time Entropy Estimator ---
export const PasswordGenTool: React.FC = () => {
  useLocaleRender();
    const [length, setLength] = useState(16);
    const [options, setOptions] = useState({
        uppercase: true,
        lowercase: true,
        numbers: true,
        symbols: true,
    });
    const [password, setPassword] = useState('');
    const [copied, setCopied] = useState(false);
    const [zxcvbnLoaded, setZxcvbnLoaded] = useState(false);
    const [optionWarning, setOptionWarning] = useState('');
    const [zxcvbnRuntimeState, setZxcvbnRuntimeState] = useState<RuntimeAssetLoaderState>({
        status: 'idle',
        label: 'zxcvbn',
        version: runtimeAsset('zxcvbn').version,
        source: runtimeAsset('zxcvbn').url,
    });

    const loadZxcvbn = useCallback(() => {
        if (cryptoWindow().zxcvbn) {
            Promise.resolve().then(() => setZxcvbnLoaded(true));
            return;
        }
        loadScriptWithCache(runtimeAsset('zxcvbn').url, {
            label: 'zxcvbn',
            expectedSha256: runtimeAsset('zxcvbn').sha256,
            version: runtimeAsset('zxcvbn').version,
            onStatus: event => setZxcvbnRuntimeState({
                status: event.status,
                label: event.label,
                version: event.version,
                source: event.src,
                attempt: event.attempt,
                progress: event.progress,
                error: event.message,
            }),
        })
            .then(() => setZxcvbnLoaded(true))
            .catch((err) => console.error('Failed to load zxcvbn script', err));
    }, []);

    // Dynamic injection of zxcvbn.js
    useEffect(() => {
        loadZxcvbn();
    }, [loadZxcvbn]);

    const generatePassword = useCallback((len: number, opts: typeof options) => {
        return generateUnbiasedPassword(len, opts);
    }, []);

    // Initial password generation on mount or load
    useEffect(() => {
        const initialPass = generatePassword(16, {
            uppercase: true,
            lowercase: true,
            numbers: true,
            symbols: true,
        });
        Promise.resolve().then(() => setPassword(initialPass));
    }, [generatePassword]);

    // Live derived entropy updates using useMemo instead of useEffect setState
    const entropyResult = useMemo(() => {
        const zxcvbn = cryptoWindow().zxcvbn;
        if (zxcvbnLoaded && zxcvbn && password) {
            return zxcvbn(password);
        }
        return null;
    }, [password, zxcvbnLoaded]);

    const generate = useCallback(() => {
        setPassword(generatePassword(length, options));
    }, [length, options, generatePassword]);

    const handleLengthChange = (v: number) => {
        setLength(v);
        setPassword(generatePassword(v, options));
    };

    const handleOptionChange = (key: keyof typeof options) => {
        const newOpts = {...options, [key]: !options[key]};
        if (!buildPasswordCharset(newOpts)) {
            setOptionWarning('至少需要保留一种字符类型。');
            return;
        }
        setOptionWarning('');
        setOptions(newOpts);
        setPassword(generatePassword(length, newOpts));
    };

    const copyPass = async () => {
        try { await navigator.clipboard.writeText(password); } catch (error) { notifyToast({ title: tr('复制失败'), description: getErrorMessage(error), tone: 'error' }); return; }
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const scoreInfo = useMemo(() => {
        if (!entropyResult) return { width: '0%', color: 'bg-slate-200', text: '计算中...' };
        const score = entropyResult.score;
        switch (score) {
            case 0: return { width: '15%', color: 'bg-rose-500', text: '危！极易破解 ⚠️' };
            case 1: return { width: '35%', color: 'bg-orange-500', text: '弱！低安全 ⚠️' };
            case 2: return { width: '60%', color: 'bg-amber-500', text: '中！中等安全 🟡' };
            case 3: return { width: '80%', color: 'bg-emerald-400', text: '强！高安全 🟢' };
            case 4: return { width: '100%', color: 'bg-emerald-600', text: '极强！军事级安全 🛡️' };
            default: return { width: '0%', color: 'bg-slate-200', text: '未知' };
        }
    }, [entropyResult]);

    return (
        <Card className="h-full flex flex-col">
            <CardHeader
                title={tr("密码生成与 Zxcvbn 破解时延估算器")}
                description={tr("生成高强度随机密码，基于 Zxcvbn 熵值算法离线计算破解成本，多维度可视化黑客暴力破解的时延。")}
                actions={<Button size="sm" onClick={generate} icon={<RefreshCcw className="w-4 h-4"/>}>{tr("刷新")}</Button>}
            />
            <CardContent className="flex-1 overflow-auto space-y-6">
                <RuntimeAssetStatusPanel state={zxcvbnRuntimeState} onRetry={loadZxcvbn} compact />
                <div className="relative">
                    <input aria-label={tr('密码')}
                        type="text"
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        className="tool-panel flex min-h-[4.5rem] w-full items-center justify-center break-all p-4 pr-14 text-center font-mono text-xl md:text-2xl tracking-normal text-slate-950 focus:outline-none focus:ring-2 focus:ring-primary-200 bg-white"
                    />
                    <Button title={tr('复制密码')}
                        size="sm"
                        variant="ghost"
                        className="absolute top-2 right-2 bg-white/70 backdrop-blur"
                        onClick={copyPass}
                    >
                        {copied ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                    </Button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Controls */}
                    <div className="tool-panel p-4 space-y-4">
                        <div className="flex flex-wrap gap-2">{[12, 16, 24, 32].map(value => <Button key={value} size="sm" variant={length === value ? 'primary' : 'secondary'} onClick={() => handleLengthChange(value)}>{value}</Button>)}</div>
                        <div>
                             <label htmlFor="password-length" className="flex justify-between text-sm font-semibold text-slate-700 mb-2">
                                 <span>{tr("密码长度:")}{length}</span>
                             </label>
                             <input id="password-length"
                                type="range"
                                min="6"
                                max="64"
                                value={length}
                                onChange={e => handleLengthChange(Number(e.target.value))}
                                className="w-full accent-primary-600"
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            {Object.keys(options).map(key => (
                                <label key={key} className="tool-panel flex cursor-pointer items-center gap-2.5 p-2.5 transition-colors hover:bg-white text-xs font-semibold">
                                    <input
                                        type="checkbox"
                                        checked={options[key as keyof typeof options]}
                                        onChange={() => handleOptionChange(key as keyof typeof options)}
                                        className="w-4 h-4 text-primary-600 rounded focus:ring-primary-500"
                                    />
                                    <span className="text-slate-700">{{ uppercase: tr('大写字母'), lowercase: tr('小写字母'), numbers: tr('数字'), symbols: tr('符号') }[key] || key}</span>
                                </label>
                            ))}
                        </div>
                        {optionWarning && <div className="status-warning p-2 text-xs">{optionWarning}</div>}
                    </div>

                    {/* Live Entropy Estimations */}
                    <div className="tool-panel p-4 space-y-4">
                        <div>
                            <div className="flex justify-between text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">
                                <span>{tr("安全评级与强度")}</span>
                                <span>{tr(scoreInfo.text)}</span>
                            </div>
                            <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2.5 overflow-hidden">
                                <div className={`h-full transition-all duration-350 ${scoreInfo.color}`} style={{ width: scoreInfo.width }} />
                            </div>
                        </div>

                        {entropyResult ? (
                            <div className="space-y-2 text-xs">
                                <div className="border-b pb-2 dark:border-slate-800">
                                    <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{tr("估算密码信息熵")}</div>
                                    <strong className="font-mono text-sm text-slate-800 dark:text-slate-200">
                                        {entropyResult.guesses_log10 ? entropyResult.guesses_log10.toFixed(2) : '0.00'} log10 bits
                                    </strong>
                                </div>
                                <div className="grid grid-cols-2 gap-2 border-b pb-2 dark:border-slate-800">
                                    <div>
                                        <div className="text-[10px] font-bold text-slate-400 uppercase">{tr("在线攻击时延")}</div>
                                        <span className="font-semibold text-slate-700 dark:text-slate-350">
                                            {entropyResult.crack_times_display?.online_no_throttling_10_guesses_per_second || tr('极速')}
                                        </span>
                                    </div>
                                    <div>
                                        <div className="text-[10px] font-bold text-slate-400 uppercase">{tr("高速离线哈希攻击")}</div>
                                        <span className="font-semibold text-rose-700 dark:text-rose-400">
                                            {entropyResult.crack_times_display?.offline_fast_hashing_1e10_per_second || tr('即刻')}
                                        </span>
                                    </div>
                                </div>
                                {entropyResult.feedback && (entropyResult.feedback.warning || entropyResult.feedback.suggestions.length > 0) && (
                                    <div className="bg-amber-50 dark:bg-amber-950/20 p-2.5 rounded-lg border border-amber-200 dark:border-amber-900/30 text-amber-800 dark:text-amber-400 text-[10px]">
                                        {entropyResult.feedback.warning && (
                                            <p className="font-bold mb-1">⚠️ {entropyResult.feedback.warning}</p>
                                        )}
                                        {entropyResult.feedback.suggestions.map((sug, idx) => (
                                            <p key={idx}>• {sug}</p>
                                        ))}
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="text-xs text-slate-400 italic">
                                {zxcvbnRuntimeState.status === 'error'
                                    ? tr('密码生成器仍可离线使用；强度审计库加载失败，可点击上方重试。')
                                    : zxcvbnLoaded ? tr('输入或生成密码以运行安全审计...') : tr('正在加载密码强度审计计算库...')}
                            </div>
                        )}
                    </div>
                </div>
            </CardContent>
        </Card>
    );
};

// ================= GPG/PGP Offline Keymaster Tool =================
const OPENPGP_VERSION = runtimeAsset('openpgp').version;
const OPENPGP_SCRIPT_URL = runtimeAsset('openpgp').url;

export const PgpKeymasterTool: React.FC = () => {
  useLocaleRender();
  const [activeTab, setActiveTab] = useState<'generate' | 'crypto' | 'sign-verify'>('generate');
  const [cryptoTask, setCryptoTask] = useState<'encrypt' | 'decrypt'>('encrypt');
  const [signTask, setSignTask] = useState<'sign' | 'verify'>('sign');
  const [openpgpLoaded, setOpenpgpLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [openpgpRuntimeState, setOpenpgpRuntimeState] = useState<RuntimeAssetLoaderState>({
    status: 'idle',
    label: 'OpenPGP',
    version: OPENPGP_VERSION,
    source: OPENPGP_SCRIPT_URL,
  });

  // Generation state
  const [genName, setGenName] = useState('Alice Vance');
  const [genEmail, setGenEmail] = useState('alice@dev.com');
  const [genPassphrase, setGenPassphrase] = useState('supersecret');
  const [genKeyType, setGenKeyType] = useState('ecc'); // 'ecc' or '2048' or '4096'
  const [genPublicKey, setGenPublicKey] = useState('');
  const [genPrivateKey, setGenPrivateKey] = useState('');

  // Encryption/Decryption state
  const [cryptoText, setCryptoText] = useState('Hello World! This is an offline PGP secure message.');
  const [cryptoPubKey, setCryptoPubKey] = useState('');
  const [cryptoPrivKey, setCryptoPrivKey] = useState('');
  const [cryptoPassphrase, setCryptoPassphrase] = useState('');
  const [cryptoResult, setCryptoResult] = useState('');

  // Sign/Verify state
  const [signText, setSignText] = useState('This message is signed by Alice to confirm identity.');
  const [signPrivKey, setSignPrivKey] = useState('');
  const [signPassphrase, setSignPassphrase] = useState('');
  const [signResultSignature, setSignResultSignature] = useState('');
  const [verifyPubKey, setVerifyPubKey] = useState('');
  const [verifySignature, setVerifySignature] = useState('');
  const [verifyStatus, setVerifyStatus] = useState<'idle' | 'valid' | 'invalid'>('idle');
  const [operationStatus, setOperationStatus] = useState<SecurityOperationStatus>('idle');
  const [operationMessage, setOperationMessage] = useState('');
  const verificationSnapshotRef = useRef('');
  verificationSnapshotRef.current = JSON.stringify([signText, verifyPubKey, verifySignature]);
  useEffect(() => { setVerifyStatus('idle'); }, [signText, verifyPubKey, verifySignature]);

  const { copied: genPubCopied, copy: copyGenPub } = useCopyToClipboard();
  const { copied: genPrivCopied, copy: copyGenPriv } = useCopyToClipboard();
  const { copied: cryptoResultCopied, copy: copyCryptoResult } = useCopyToClipboard();
  const { copied: signatureCopied, copy: copySignature } = useCopyToClipboard();

  const loadOpenPgp = useCallback(() => {
    if (cryptoWindow().openpgp) {
      Promise.resolve().then(() => setOpenpgpLoaded(true));
      return;
    }
    loadScriptWithCache(OPENPGP_SCRIPT_URL, {
      label: 'OpenPGP',
      version: OPENPGP_VERSION,
      expectedSha256: runtimeAsset('openpgp').sha256,
      sourceLabel: 'Self-hosted / SHA-256',
      onStatus: event => setOpenpgpRuntimeState({
        status: event.status,
        label: event.label,
        version: event.version,
        source: event.src,
        activeUrl: event.activeUrl,
        sourceLabel: event.sourceLabel,
        verified: event.verified,
        attempt: event.attempt,
        progress: event.progress,
        error: event.message,
      }),
    })
      .then(() => setOpenpgpLoaded(true))
      .catch(() => setError('加载 OpenPGP 库失败，请检查网络连接。'));
  }, []);

  useEffect(() => {
    loadOpenPgp();
  }, [loadOpenPgp]);

  const handleGenerateKeys = async () => {
    if (!openpgpLoaded) return;
    try {
      setIsLoading(true);
      setError('');
      const openpgp = cryptoWindow().openpgp;
      if (!openpgp) throw new Error('OpenPGP library is not loaded');

      const options = genKeyType === 'ecc'
        ? { type: 'ecc' as const, curve: 'curve25519', userIDs: [{ name: genName, email: genEmail }], passphrase: genPassphrase }
        : { type: 'rsa' as const, rsaBits: Number(genKeyType), userIDs: [{ name: genName, email: genEmail }], passphrase: genPassphrase };

      const { privateKey, publicKey } = await openpgp.generateKey(options);
      setGenPublicKey(publicKey);
      setGenPrivateKey(privateKey);
      setOperationStatus('success');
      setOperationMessage('密钥对已生成。为避免私钥被意外带入其他操作区，请使用结果区的显式载入按钮。');
      setIsLoading(false);
    } catch (err) {
      const message = getErrorMessage(err);
      setError('生成密钥对失败: ' + message);
      setOperationStatus('error');
      setOperationMessage(`生成密钥对失败: ${message}`);
      notifyToast({ title: '生成密钥对失败', description: message, tone: 'error' });
      setIsLoading(false);
    }
  };

  const handleEncrypt = async () => {
    setOperationStatus('validating');
    if (!openpgpLoaded) {
      setOperationStatus('error');
      setOperationMessage('OpenPGP 库尚未加载完成，请等待运行时面板显示 ready 后重试。');
      return;
    }
    if (!cryptoPubKey) {
      setOperationStatus('error');
      setOperationMessage('请先输入收件人公钥！');
      return;
    }
    try {
      setOperationStatus('running');
      setOperationMessage('正在本地加密消息...');
      setIsLoading(true);
      const openpgp = cryptoWindow().openpgp;
      if (!openpgp) throw new Error('OpenPGP library is not loaded');
      const message = await openpgp.createMessage({ text: cryptoText });
      const publicKeyObj = await openpgp.readKey({ armoredKey: cryptoPubKey });

      const encrypted = await openpgp.encrypt({
        message,
        encryptionKeys: publicKeyObj
      });
      setCryptoResult(encrypted);
      setOperationStatus('success');
      setOperationMessage('消息已在浏览器本地完成加密。');
      setIsLoading(false);
    } catch (err) {
      const message = getErrorMessage(err);
      setOperationStatus('error');
      setOperationMessage(`加密失败，请核对公钥格式或消息内容: ${message}`);
      notifyToast({ title: 'PGP 加密失败', description: message, tone: 'error' });
      setIsLoading(false);
    }
  };

  const handleDecrypt = async () => {
    setOperationStatus('validating');
    if (!openpgpLoaded) {
      setOperationStatus('error');
      setOperationMessage('OpenPGP 库尚未加载完成，请等待运行时面板显示 ready 后重试。');
      return;
    }
    if (!cryptoPrivKey) {
      setOperationStatus('error');
      setOperationMessage('请先输入您的私钥！');
      return;
    }
    try {
      setOperationStatus('running');
      setOperationMessage('正在本地解密消息...');
      setIsLoading(true);
      const openpgp = cryptoWindow().openpgp;
      if (!openpgp) throw new Error('OpenPGP library is not loaded');
      const message = await openpgp.readMessage({ armoredMessage: cryptoText });
      let privateKeyObj = await openpgp.readPrivateKey({ armoredKey: cryptoPrivKey });

      if (cryptoPassphrase) {
        privateKeyObj = await openpgp.decryptKey({
          privateKey: privateKeyObj,
          passphrase: cryptoPassphrase
        });
      }

      const { data: decrypted } = await openpgp.decrypt({
        message,
        decryptionKeys: privateKeyObj
      });
      setCryptoResult(decrypted);
      setOperationStatus('success');
      setOperationMessage('消息已完成解密。');
      setIsLoading(false);
    } catch (err) {
      const message = getErrorMessage(err);
      setOperationStatus('error');
      setOperationMessage(`解密失败，请检查私钥、保护密码或密文是否匹配: ${message}`);
      notifyToast({ title: 'PGP 解密失败', description: message, tone: 'error' });
      setIsLoading(false);
    }
  };

  const handleSign = async () => {
    setOperationStatus('validating');
    if (!openpgpLoaded) {
      setOperationStatus('error');
      setOperationMessage('OpenPGP 库尚未加载完成，请等待运行时面板显示 ready 后重试。');
      return;
    }
    if (!signPrivKey) {
      setOperationStatus('error');
      setOperationMessage('请先输入签署私钥！');
      return;
    }
    try {
      setOperationStatus('running');
      setOperationMessage('正在生成本地脱水签名...');
      setIsLoading(true);
      const openpgp = cryptoWindow().openpgp;
      if (!openpgp) throw new Error('OpenPGP library is not loaded');
      const message = await openpgp.createMessage({ text: signText });
      let privateKeyObj = await openpgp.readPrivateKey({ armoredKey: signPrivKey });

      if (signPassphrase) {
        privateKeyObj = await openpgp.decryptKey({
          privateKey: privateKeyObj,
          passphrase: signPassphrase
        });
      }

      const signature = await openpgp.sign({
        message,
        signingKeys: privateKeyObj,
        detached: true
      });
      setSignResultSignature(signature);
      setVerifySignature(signature);
      setOperationStatus('success');
      setOperationMessage('签名已生成。验证区已载入签名，但公钥仍需显式填写或载入。');
      setIsLoading(false);
    } catch (err) {
      const message = getErrorMessage(err);
      setOperationStatus('error');
      setOperationMessage(`签署失败，请检查私钥、保护密码或消息内容: ${message}`);
      notifyToast({ title: 'PGP 签署失败', description: message, tone: 'error' });
      setIsLoading(false);
    }
  };

  const handleVerify = async () => {
    const snapshot = verificationSnapshotRef.current;
    setOperationStatus('validating');
    if (!openpgpLoaded) {
      setOperationStatus('error');
      setOperationMessage('OpenPGP 库尚未加载完成，请等待运行时面板显示 ready 后重试。');
      return;
    }
    if (!verifyPubKey || !verifySignature) {
      setOperationStatus('error');
      setOperationMessage('请确保已填入验证公钥与待校验签名！');
      return;
    }
    try {
      setOperationStatus('running');
      setOperationMessage('正在核验签名...');
      setIsLoading(true);
      const openpgp = cryptoWindow().openpgp;
      if (!openpgp) throw new Error('OpenPGP library is not loaded');
      const message = await openpgp.createMessage({ text: signText });
      const signatureObj = await openpgp.readSignature({ armoredSignature: verifySignature });
      const publicKeyObj = await openpgp.readKey({ armoredKey: verifyPubKey });

      const verificationResult = await openpgp.verify({
        message,
        signature: signatureObj,
        verificationKeys: publicKeyObj
      });
      const { signatures } = verificationResult;
      const isValid = signatures.length > 0 && await signatures[0].verified;
      if (verificationSnapshotRef.current !== snapshot) { setIsLoading(false); return; }
      setVerifyStatus(isValid ? 'valid' : 'invalid');
      setOperationStatus(isValid ? 'success' : 'error');
      setOperationMessage(isValid ? '签名核验通过。' : '签名无效：公钥不匹配，或消息/签名已被修改。');
      setIsLoading(false);
    } catch (err) {
      if (verificationSnapshotRef.current !== snapshot) { setIsLoading(false); return; }
      const message = getErrorMessage(err);
      setOperationStatus('error');
      setOperationMessage(`签名验证失败，请检查公钥、签名格式和消息内容: ${message}`);
      notifyToast({ title: 'PGP 签名验证失败', description: message, tone: 'error' });
      setVerifyStatus('invalid');
      setIsLoading(false);
    }
  };

  const loadGeneratedKeysToCrypto = () => {
    setCryptoPubKey(genPublicKey);
    setCryptoPrivKey(genPrivateKey);
    setOperationStatus('success');
    setOperationMessage('已显式载入生成的公钥/私钥到加解密区。');
  };

  const loadGeneratedKeysToSignVerify = () => {
    setSignPrivKey(genPrivateKey);
    setVerifyPubKey(genPublicKey);
    setOperationStatus('success');
    setOperationMessage('已显式载入生成的私钥/公钥到签名与核验区。');
  };

  const clearSensitivePgpInputs = () => {
    setCryptoPrivKey('');
    setCryptoPassphrase('');
    setSignPrivKey('');
    setSignPassphrase('');
    setOperationStatus('success');
    setOperationMessage('已清除 PGP 私钥与保护密码输入。生成结果区内容仍保留，方便您下载或复制。');
  };

  const downloadKey = (armorText: string, filename: string) => {
    const blob = new Blob([armorText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title={tr("GPG / PGP 离线安全密钥加解密中心")}
        description={tr("选择生成密钥、文本加解密或签名核验。密钥通过显式操作载入对应任务。")}
      />
      <div className="px-4 pt-4">
        <RuntimeAssetStatusPanel state={openpgpRuntimeState} onRetry={loadOpenPgp} compact />
      </div>
      <div className="flex flex-wrap border-b border-slate-200 dark:border-slate-800 px-4">
        {([
          ['generate', tr('生成密钥对')],
          ['crypto', tr('文本加密 / 解密')],
          ['sign-verify', tr('消息数字签名 / 核验')],
        ] as const).map(([tab, label]) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`py-3 px-5 text-xs font-bold border-b-2 transition-all ${
              activeTab === tab
                ? 'border-primary-500 text-primary-600'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            {tr(label)}
          </button>
        ))}
      </div>
      <CardContent className="flex-1 overflow-auto min-h-0">
        {!openpgpLoaded && (
          <div className="p-3 bg-blue-50 text-blue-700 rounded-xl text-xs mb-4 flex items-center gap-2 animate-pulse">
            <Info className="w-4 h-4" />
            <span>{tr("正在载入 OpenPGP WebAssembly 密码学安全计算核心，请稍后...")}</span>
          </div>
        )}

        {error && (
          <div className="p-3 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs mb-4">
            {tr(error)}
          </div>
        )}

        <div className="mb-4">
          <SecurityStatusPanel status={operationStatus} message={tr(operationMessage)} />
        </div>

        {activeTab === 'generate' && (
          <div className="grid grid-cols-1 lg:grid-cols-[20rem_minmax(0,1fr)] gap-5 min-h-[28rem]">
            {/* Gen Left Form */}
            <div className="space-y-4">
              <div>
                <FieldLabel htmlFor="pgp-name">{tr("用户名 / UID")}</FieldLabel>
                <Input id="pgp-name" value={genName} onChange={e => setGenName(e.target.value)} placeholder="Alice Vance" />
              </div>
              <div>
                <FieldLabel htmlFor="pgp-email">{tr("邮箱 (Email)")}</FieldLabel>
                <Input id="pgp-email" value={genEmail} onChange={e => setGenEmail(e.target.value)} placeholder="alice@dev.com" />
              </div>
              <div>
                <FieldLabel htmlFor="pgp-passphrase">{tr("私钥保护密码 (Passphrase)")}</FieldLabel>
                <Input id="pgp-passphrase" type="password" value={genPassphrase} onChange={e => setGenPassphrase(e.target.value)} placeholder={tr("守护您的私钥...")} />
              </div>
              <div>
                <FieldLabel htmlFor="pgp-algorithm">{tr("算法类型 (Key Type)")}</FieldLabel>
                <Select id="pgp-algorithm" value={genKeyType} onChange={e => setGenKeyType(e.target.value)}>
                  <option value="ecc">{tr("ECC (Curve25519) - 极速/轻量")}</option>
                  <option value="2048">{tr("RSA-2048 - 传统兼容")}</option>
                  <option value="4096">{tr("RSA-4096 - 超高安全强度")}</option>
                </Select>
              </div>
              <Button
                className="w-full"
                onClick={handleGenerateKeys}
                disabled={isLoading || !openpgpLoaded}
                isLoading={isLoading}
              >
                {tr("生成 GPG/PGP 密钥对")}</Button>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                {tr("私钥不会再自动填入解密或签名区。生成后请按需使用右侧按钮显式载入，避免敏感材料被意外带到其他操作。")}</div>
            </div>

            {/* Gen Right Outputs */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="flex flex-col min-h-0 gap-2">
                <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
                  <FieldLabel>{tr("公钥 (Public Key)")}</FieldLabel>
                  <div className="flex gap-1.5">
                    <Button size="xs" variant="secondary" onClick={() => copyGenPub(genPublicKey)} disabled={!genPublicKey}>
                      {genPubCopied ? tr('已复制') : tr('复制')}
                    </Button>
                    <Button size="xs" variant="secondary" onClick={() => downloadKey(genPublicKey, 'gpg_public.key')} disabled={!genPublicKey}>
                      {tr("下载")}</Button>
                    <Button size="xs" variant="secondary" onClick={loadGeneratedKeysToCrypto} disabled={!genPublicKey || !genPrivateKey}>
                      {tr("载入加解密")}</Button>
                  </div>
                </div>
                <textarea
                  readOnly
                  className="flex-1 p-3 bg-slate-900 text-slate-100 rounded-xl font-mono text-[10px] resize-none overflow-auto border border-slate-700"
                  value={genPublicKey} placeholder={tr("生成后的公钥会显示在这里，可复制、下载或载入加解密。")}
                />
              </div>

              <div className="flex flex-col min-h-0 gap-2">
                <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
                  <FieldLabel>{tr("加密私钥 (Protected Private Key)")}</FieldLabel>
                  <div className="flex gap-1.5">
                    <Button size="xs" variant="secondary" onClick={() => copyGenPriv(genPrivateKey)} disabled={!genPrivateKey}>
                      {genPrivCopied ? tr('已复制') : tr('复制')}
                    </Button>
                    <Button size="xs" variant="secondary" onClick={() => downloadKey(genPrivateKey, 'gpg_private.key')} disabled={!genPrivateKey}>
                      {tr("下载")}</Button>
                    <Button size="xs" variant="secondary" onClick={loadGeneratedKeysToSignVerify} disabled={!genPublicKey || !genPrivateKey}>
                      {tr("载入签名区")}</Button>
                  </div>
                </div>
                <textarea
                  readOnly
                  className="flex-1 p-3 bg-slate-900 text-slate-100 rounded-xl font-mono text-[10px] resize-none overflow-auto border border-slate-700"
                  value={genPrivateKey} placeholder={tr("生成后的加密私钥会显示在这里，可复制、下载或载入签名。")}
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'crypto' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 min-h-[28rem]">
            {/* Input message and keys */}
            <div className="flex flex-col gap-4 min-h-0">
              <div className="flex gap-2"><Button size="sm" variant={cryptoTask === 'encrypt' ? 'primary' : 'secondary'} onClick={() => setCryptoTask('encrypt')}>{tr("加密")}</Button><Button size="sm" variant={cryptoTask === 'decrypt' ? 'primary' : 'secondary'} onClick={() => setCryptoTask('decrypt')}>{tr("解密")}</Button></div>
              <div className="flex flex-col min-h-0 flex-1 gap-1.5">
                <FieldLabel>{tr("输入文本消息 (待加密明文 / 待解密密文)")}</FieldLabel>
                <textarea
                  className="flex-1 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white font-mono text-xs focus:outline-none resize-none overflow-auto leading-relaxed"
                  value={cryptoText}
                  onChange={e => setCryptoText(e.target.value)}
                />
              </div>

              <div className="grid gap-3">
                <div className={cryptoTask === 'encrypt' ? 'flex flex-col min-h-[8rem]' : 'hidden'}>
                  <FieldLabel>{tr("收件人公钥 (用于加密)")}</FieldLabel>
                  <textarea
                    className="flex-1 p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/30 font-mono text-[9px] focus:outline-none resize-none overflow-auto"
                    value={cryptoPubKey}
                    onChange={e => setCryptoPubKey(e.target.value)}
                    placeholder="-----BEGIN PGP PUBLIC KEY BLOCK-----..."
                  />
                </div>
                <div className={cryptoTask === 'decrypt' ? 'flex flex-col min-h-[8rem] gap-2' : 'hidden'}>
                  <div className="flex-1 flex flex-col min-h-0">
                    <FieldLabel>{tr("签署私钥 (用于解密)")}</FieldLabel>
                    <textarea
                      className="flex-1 p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/30 font-mono text-[9px] focus:outline-none resize-none overflow-auto"
                      value={cryptoPrivKey}
                      onChange={e => setCryptoPrivKey(e.target.value)}
                      placeholder="-----BEGIN PGP PRIVATE KEY BLOCK-----..."
                    />
                  </div>
                  <div>
                    <Input
                      type="password"
                      className="text-xs p-2 h-8"
                      value={cryptoPassphrase}
                      onChange={e => setCryptoPassphrase(e.target.value)}
                      placeholder={tr("私钥保护密码")}
                    />
                  </div>
                </div>
              </div>

              <div className="flex gap-3">
                <Button className={cryptoTask === 'encrypt' ? 'flex-1' : 'hidden'} onClick={handleEncrypt} disabled={isLoading || !openpgpLoaded}>
                  <Lock className="w-4 h-4 mr-1.5" />{tr("加密消息 (Encrypt)")}</Button>
                <Button className={cryptoTask === 'decrypt' ? 'flex-1' : 'hidden'} variant="secondary" onClick={handleDecrypt} disabled={isLoading || !openpgpLoaded}>
                  <Unlock className="w-4 h-4 mr-1.5" />{tr("解密消息 (Decrypt)")}</Button>
                <Button variant="ghost" onClick={clearSensitivePgpInputs}>
                  {tr("清除敏感输入")}</Button>
              </div>
            </div>

            {/* Results pane */}
            <div className="flex flex-col gap-2 min-h-0">
              <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
                <FieldLabel>{tr("加解密计算结果")}</FieldLabel>
                <Button size="xs" variant="secondary" onClick={() => copyCryptoResult(cryptoResult)} disabled={!cryptoResult}>
                  {cryptoResultCopied ? tr('已复制') : tr('复制结果')}
                </Button>
              </div>
              <textarea
                readOnly
                className="flex-1 p-4 bg-slate-950 text-emerald-400 rounded-xl font-mono text-[11px] leading-relaxed resize-none overflow-auto border border-slate-850"
                value={cryptoResult || '// 运行结果将在这里实时显示'}
              />
            </div>
          </div>
        )}

        {activeTab === 'sign-verify' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 min-h-[28rem]">
            {/* Sign & Verify forms */}
            <div className="flex flex-col gap-4 min-h-0">
              <div className="flex gap-2"><Button size="sm" variant={signTask === 'sign' ? 'primary' : 'secondary'} onClick={() => setSignTask('sign')}>{tr("制作签名")}</Button><Button size="sm" variant={signTask === 'verify' ? 'primary' : 'secondary'} onClick={() => setSignTask('verify')}>{tr("核验签名")}</Button></div>
              <div className="flex flex-col min-h-0 flex-1 gap-1.5">
                <FieldLabel>{tr("待处理的文本消息 (Message)")}</FieldLabel>
                <textarea
                  className="flex-1 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white font-mono text-xs focus:outline-none resize-none overflow-auto leading-relaxed"
                  value={signText}
                  onChange={e => setSignText(e.target.value)}
                />
              </div>

              <div className="grid gap-4">
                {/* Sign inputs */}
                <div className={signTask === 'sign' ? 'space-y-2.5' : 'hidden'}>
                  <h5 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-primary-500" />
                    <span>{tr("制作数字签名")}</span>
                  </h5>
                  <textarea
                    className="w-full h-24 p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/30 font-mono text-[9px] focus:outline-none resize-none overflow-auto"
                    value={signPrivKey}
                    onChange={e => setSignPrivKey(e.target.value)}
                    placeholder={tr("签署者的私钥 -----BEGIN PGP PRIVATE KEY BLOCK-----")}
                  />
                  <Input
                    type="password"
                    className="text-xs p-2 h-8"
                    value={signPassphrase}
                    onChange={e => setSignPassphrase(e.target.value)}
                    placeholder={tr("私钥保护密码 (Passphrase)")}
                  />
                  <Button className="w-full size-sm" onClick={handleSign} disabled={isLoading || !openpgpLoaded}>
                    {tr("生成签名 (Sign)")}</Button>
                  <Button className="w-full size-sm" variant="ghost" onClick={clearSensitivePgpInputs}>
                    {tr("清除私钥/密码")}</Button>
                </div>

                {/* Verify inputs */}
                <div className={signTask === 'verify' ? 'space-y-2.5' : 'hidden'}>
                  <h5 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <Unlock className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{tr("核验数字签名")}</span>
                  </h5>
                  <textarea
                    className="w-full h-24 p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/30 font-mono text-[9px] focus:outline-none resize-none overflow-auto"
                    value={verifyPubKey}
                    onChange={e => setVerifyPubKey(e.target.value)}
                    placeholder={tr("签署者的公钥 -----BEGIN PGP PUBLIC KEY BLOCK-----")}
                  />
                  <textarea
                    className="w-full h-20 p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/30 font-mono text-[9px] focus:outline-none resize-none overflow-auto"
                    value={verifySignature}
                    onChange={e => setVerifySignature(e.target.value)}
                    placeholder={tr("脱水签名 block -----BEGIN PGP SIGNATURE-----")}
                  />
                  <Button className="w-full size-sm" variant="secondary" onClick={handleVerify} disabled={isLoading || !openpgpLoaded}>
                    {tr("验证签名有效性 (Verify)")}</Button>
                </div>
              </div>
            </div>

            {/* Results pane */}
            <div className="flex flex-col gap-4 min-h-0">
              <div className="flex-1 flex flex-col gap-2 min-h-0">
                <div className="flex flex-wrap justify-between items-center gap-2 text-xs">
                  <FieldLabel>{tr("脱水数字签名 (Armored Detached Signature)")}</FieldLabel>
                  <Button size="xs" variant="secondary" onClick={() => copySignature(signResultSignature)} disabled={!signResultSignature}>
                    {signatureCopied ? tr('已复制') : tr('复制签名')}
                  </Button>
                </div>
                <textarea
                  readOnly
                  className="flex-1 p-3 bg-slate-950 text-indigo-400 rounded-xl font-mono text-[10px] leading-normal resize-none overflow-auto border border-slate-850"
                  value={signResultSignature || '// 生成的签名 Block 将在此渲染'}
                />
              </div>

              {/* Status report */}
              {verifyStatus === 'valid' && (
                <div className="p-4 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 rounded-xl text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping inline-block" />
                  <span>🟢 <b>{tr("签名有效！")}</b>{tr("该消息确由公钥持有者签署，内容未经任何非法篡改。")}</span>
                </div>
              )}

              {verifyStatus === 'invalid' && (
                <div className="p-4 bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 rounded-xl text-rose-800 dark:text-rose-400 text-xs font-semibold flex items-center gap-2.5">
                  <span>🔴 <b>{tr("警告：签名无效！")}</b>{tr("核验公钥不匹配，或消息内容已被串改或损坏。")}</span>
                </div>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export { SmCryptoSuiteTool } from './security/SmCryptoSuiteTool';
