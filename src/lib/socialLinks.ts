export interface CompanySocialLinks {
  instagram?: string;
  facebook?: string;
  tiktok?: string;
  youtube?: string;
  linkedin?: string;
  twitter?: string;
  pinterest?: string;
}

export type SocialPlatformKey = keyof CompanySocialLinks;

export function parseSocialLinks(json?: string | null): CompanySocialLinks {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object') return {};
    return {
      instagram: typeof parsed.instagram === 'string' ? parsed.instagram.trim() : '',
      facebook: typeof parsed.facebook === 'string' ? parsed.facebook.trim() : '',
      tiktok: typeof parsed.tiktok === 'string' ? parsed.tiktok.trim() : '',
      youtube: typeof parsed.youtube === 'string' ? parsed.youtube.trim() : '',
      linkedin: typeof parsed.linkedin === 'string' ? parsed.linkedin.trim() : '',
      twitter: typeof parsed.twitter === 'string' ? parsed.twitter.trim() : '',
      pinterest: typeof parsed.pinterest === 'string' ? parsed.pinterest.trim() : '',
    };
  } catch {
    return {};
  }
}

export function normalizeSocialUrl(
  raw?: string | null,
  platform?: SocialPlatformKey | 'website',
): string {
  const value = String(raw ?? '').trim();
  if (!value) return '';

  // Reject dangerous URI schemes
  if (/^(javascript|data|vbscript|file):/i.test(value)) {
    return '';
  }

  if (/^https?:\/\//i.test(value)) {
    return value;
  }

  // Handle @username or bare handles for major social networks
  const cleanHandle = value.replace(/^@+/, '').replace(/^\/+/, '');
  if (!cleanHandle) return '';

  if (value.includes('.') && !value.startsWith('@')) {
    return `https://${value.replace(/^\/+/, '')}`;
  }

  switch (platform) {
    case 'instagram':
      return `https://instagram.com/${cleanHandle}`;
    case 'facebook':
      return `https://facebook.com/${cleanHandle}`;
    case 'tiktok':
      return `https://tiktok.com/@${cleanHandle}`;
    case 'youtube':
      return `https://youtube.com/@${cleanHandle}`;
    case 'linkedin':
      return `https://linkedin.com/company/${cleanHandle}`;
    case 'twitter':
      return `https://x.com/${cleanHandle}`;
    case 'pinterest':
      return `https://pinterest.com/${cleanHandle}`;
    case 'website':
    default:
      return `https://${cleanHandle}`;
  }
}

export function formatInstagramDisplay(raw?: string | null): string {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  if (value.startsWith('@')) return value;
  try {
    const url = new URL(normalizeSocialUrl(value, 'instagram'));
    const seg = url.pathname.replace(/^\/+|\/+$/g, '').split('/')[0];
    return seg ? `@${seg}` : 'Instagram';
  } catch {
    return `@${value.replace(/^@+/, '')}`;
  }
}

export function buildWhatsAppDirectUrl(
  phoneOrWhatsapp?: string | null,
  companyName?: string,
  customMessage?: string,
): string {
  const digits = String(phoneOrWhatsapp ?? '').replace(/\D/g, '');
  if (digits.length < 10) return '';
  const fullNumber = digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`;
  const greeting =
    customMessage && customMessage.trim()
      ? customMessage.trim()
      : companyName
        ? `Olá! Gostaria de falar com o atendimento (SAC) da ${companyName}.`
        : 'Olá! Gostaria de falar com o atendimento (SAC).';
  return `https://wa.me/${fullNumber}?text=${encodeURIComponent(greeting)}`;
}

export function buildEmailDirectUrl(email?: string | null, companyName?: string): string {
  const trimmed = String(email ?? '').trim();
  if (!trimmed || !trimmed.includes('@')) return '';
  const subject = companyName ? `Fale Conosco / SAC - ${companyName}` : 'Fale Conosco / SAC';
  return `mailto:${trimmed}?subject=${encodeURIComponent(subject)}`;
}
