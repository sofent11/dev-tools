import { translateUi as tr, useLocaleRender } from '../../../src/i18n/render';
import React from 'react';
import { Hash, KeyRound, Shield } from 'lucide-react';
import { TabbedToolbox, SubTool, lazyNamed } from '../shared/TabbedToolbox';

const JwtTool = lazyNamed(() => import('../SecurityTools'), 'JwtTool');
const HashTool = lazyNamed(() => import('../SecurityTools'), 'HashTool');
const HmacTool = lazyNamed(() => import('../SecurityTools'), 'HmacTool');
const PasswordGenTool = lazyNamed(() => import('../SecurityTools'), 'PasswordGenTool');
const BasicAuthTool = lazyNamed(() => import('../security'), 'BasicAuthTool');
const CertificateParserTool = lazyNamed(() => import('../security'), 'CertificateParserTool');
const AsymmetricKeyTool = lazyNamed(() => import('../security/AsymmetricKeyTool'), 'AsymmetricKeyTool');
const PgpKeymasterTool = lazyNamed(() => import('../SecurityTools'), 'PgpKeymasterTool');
const SmCryptoSuiteTool = lazyNamed(() => import('../SecurityTools'), 'SmCryptoSuiteTool');

const subTools: SubTool[] = [
  { id: 'jwt', stage: 'supported', name: 'JWT 解析', description: '载荷与时间声明', icon: Shield, component: JwtTool },
  { id: 'hash', stage: 'supported', name: 'Hash 生成', description: 'MD5, SHA1, SHA256, SHA512', icon: Hash, component: HashTool },
  { id: 'hmac', stage: 'supported', name: 'HMAC 计算', description: 'HMAC-SHA256 计算', icon: Shield, component: HmacTool },
  { id: 'password', stage: 'supported', name: '密码生成', description: '高强度随机密码与强度审计', icon: KeyRound, component: PasswordGenTool },
  { id: 'basic-auth', stage: 'supported', name: 'Basic Auth 生成器', description: 'Authorization Header', icon: KeyRound, component: BasicAuthTool },
  { id: 'cert-parser', stage: 'supported', name: 'PEM / 证书解析', description: '证书与密钥结构、算法参数和公私钥配对', icon: Shield, component: CertificateParserTool },
  { id: 'asymmetric-key', stage: 'supported', name: '非对称密钥转换', description: 'PEM / JWK / DER 互转与参数检查', icon: Shield, component: AsymmetricKeyTool },
  { id: 'pgp-keymaster', stage: 'supported', name: 'GPG / PGP 密钥中心', description: '离线 GPG 密钥对生成与加解密', icon: Shield, component: PgpKeymasterTool },
  { id: 'sm-crypto', stage: 'supported', name: '国密算法套件 (SM2/3/4)', description: '中国商用国密离线加密/签名/哈希套件', icon: Shield, component: SmCryptoSuiteTool },
];

export const SecurityKeyStudio: React.FC = () => { useLocaleRender(); return (
  <TabbedToolbox
    title={tr("安全、令牌与密钥工作室")}
    description={tr("围绕令牌检查、摘要认证、密码生成、证书私钥和离线加密组织敏感开发辅助工具")}
    tools={subTools}
    defaultTab="jwt"
  />
); };
