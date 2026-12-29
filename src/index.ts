export { CadesClient } from './client.js';
export { CadesError, describeError, extractHresult, KNOWN_ERRORS } from './errors.js';
export type { CadesErrorCode } from './errors.js';
export { parseDistinguishedName, describeCertificate } from './dn.js';
export { parseSubject, checkExpiry } from './certificate.js';
export { bytesToBase64, base64ToBytes } from './base64.js';
export { formatDiagnosticReport } from './report.js';
export type {
    CadesClientOptions,
    CadesPlugin,
    CertificateInfo,
    CoSignOptions,
    DataSource,
    DiagnosticReport,
    DiagnosticStep,
    DistinguishedName,
    ExpiryOptions,
    ExpiryState,
    ExpiryStatus,
    ListCertificatesOptions,
    ProbeResult,
    SignerInfo,
    SignOptions,
    SignResult,
    SubjectDetails,
    VerifyOptions,
    VerifyResult,
} from './types.js';
