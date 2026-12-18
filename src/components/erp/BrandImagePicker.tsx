import React, { useEffect, useRef, useState } from 'react';
import { Globe, Image as ImageIcon, MonitorSmartphone, Trash2, Upload } from 'lucide-react';

export type BrandImageVariant = 'logo' | 'icon' | 'product' | 'banner' | 'artwork';

interface BrandImagePickerProps {
  label: string;
  helperText: string;
  value: string;
  onChange: (nextVal: string) => void;
  variant: BrandImageVariant;
  companyName?: string;
  compact?: boolean;
}

/**
 * Safely rasterizes any uploaded image file onto an offscreen canvas:
 * - 'icon': square 512x512 PNG (favicon, Desktop, Android & iOS PWA)
 * - 'logo': max 600x240 PNG/WebP preserving transparency
 * - 'product': max 900x900 WebP/PNG optimized for catalog cards & product detail
 * - 'banner': max 1400x650 WebP/JPEG optimized for full-width animated hero sliders
 * - 'artwork': max 1200x1200 WebP/JPEG optimized for customer art proofs & customization
 */
async function processImageFileToDataUri(
  file: File,
  variant: BrandImageVariant,
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione um arquivo de imagem válido (PNG, JPG, WEBP ou GIF).');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('A imagem escolhida é muito grande (máximo 10 MB).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Navegador não suporta processamento de imagem.');

    if (variant === 'icon') {
      const size = 512;
      canvas.width = size;
      canvas.height = size;
      ctx.clearRect(0, 0, size, size);
      const scale = Math.min(size / img.width, size / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      ctx.drawImage(img, (size - drawW) / 2, (size - drawH) / 2, drawW, drawH);
      return canvas.toDataURL('image/png');
    }

    if (variant === 'product') {
      const maxDim = 900;
      const scale = Math.min(1, maxDim / img.width, maxDim / img.height);
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const webp = canvas.toDataURL('image/webp', 0.86);
      if (webp.startsWith('data:image/webp') && webp.length < 1_800_000) return webp;
      return canvas.toDataURL('image/jpeg', 0.85);
    }

    if (variant === 'artwork') {
      const maxDim = 1200;
      const scale = Math.min(1, maxDim / img.width, maxDim / img.height);
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const webp = canvas.toDataURL('image/webp', 0.86);
      if (webp.startsWith('data:image/webp') && webp.length < 1_800_000) return webp;
      return canvas.toDataURL('image/jpeg', 0.85);
    }

    if (variant === 'banner') {
      const maxW = 1400;
      const maxH = 680;
      const scale = Math.min(1, maxW / img.width, maxH / img.height);
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const webp = canvas.toDataURL('image/webp', 0.84);
      if (webp.startsWith('data:image/webp') && webp.length < 2_000_000) return webp;
      return canvas.toDataURL('image/jpeg', 0.82);
    }

    // Default: 'logo'
    const maxW = 600;
    const maxH = 240;
    const scale = Math.min(1, maxW / img.width, maxH / img.height);
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    canvas.width = w;
    canvas.height = h;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const png = canvas.toDataURL('image/png');
    if (png.length > 550_000) {
      return canvas.toDataURL('image/webp', 0.88);
    }
    return png;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const BrandImagePicker: React.FC<BrandImagePickerProps> = ({
  label,
  helperText,
  value,
  onChange,
  variant,
  companyName = 'Empresa',
  compact = false,
}) => {
  const isDataUri = value.startsWith('data:image/');
  const [sourceTab, setSourceTab] = useState<'upload' | 'url'>(
    value && !isDataUri ? 'url' : 'upload',
  );
  const [urlDraft, setUrlDraft] = useState(isDataUri ? '' : value);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!value) {
      setUrlDraft('');
    } else if (!value.startsWith('data:image/')) {
      setUrlDraft(value);
    }
  }, [value]);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setProcessing(true);
    try {
      const dataUri = await processImageFileToDataUri(file, variant);
      onChange(dataUri);
      setUrlDraft('');
    } catch (err: any) {
      setError(err?.message || 'Falha ao carregar imagem.');
    } finally {
      setProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleUrlChange = (nextUrl: string) => {
    setUrlDraft(nextUrl);
    setError('');
    const trimmed = nextUrl.trim();
    if (!trimmed) {
      onChange('');
      return;
    }
    const isLocalAsset =
      (variant === 'product' || variant === 'banner' || variant === 'artwork') &&
      (trimmed.startsWith('/assets/') || trimmed.startsWith('/src/assets/'));
    if (!isLocalAsset && !/^https?:\/\//i.test(trimmed)) {
      setError('A URL da web deve começar com https:// ou http://');
      return;
    }
    onChange(trimmed);
  };

  const uploadHint =
    variant === 'icon'
      ? 'PNG, JPG ou WEBP · Ajustado automaticamente para 512×512 (Navegador, PC, Android e iOS)'
      : variant === 'product'
        ? 'PNG, JPG ou WEBP · Otimizado automaticamente até 900×900 para o catálogo e loja virtual'
        : variant === 'artwork'
          ? 'PNG, JPG ou WEBP · Otimizado em alta definição (até 1200×1200) para arte e personalização'
          : variant === 'banner'
            ? 'PNG, JPG ou WEBP · Otimizado em widescreen (até 1400×680) para o carrossel animado'
            : 'PNG transparente, JPG ou WEBP · Otimizado automaticamente para loja, ERP e PDFs';

  const urlPlaceholder =
    variant === 'icon'
      ? 'https://seusite.com.br/icone-512x512.png'
      : variant === 'product'
        ? 'https://seusite.com.br/foto-produto.jpg'
        : variant === 'artwork'
          ? 'https://seusite.com.br/arte-personalizada.png'
          : variant === 'banner'
            ? 'https://seusite.com.br/banner-principal.jpg'
            : 'https://seusite.com.br/logo-empresa.png';

  return (
    <div
      className={`rounded-xl border border-zinc-200 bg-zinc-50/70 ${compact ? 'p-3 space-y-2.5' : 'p-4 space-y-3'} dark:border-slate-700 dark:bg-slate-800/40`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <label className="block text-xs font-bold text-zinc-900 dark:text-white">{label}</label>
          {helperText && (
            <p className="text-[11px] text-zinc-500 dark:text-slate-400 mt-0.5">{helperText}</p>
          )}
        </div>
        {value && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setUrlDraft('');
              setError('');
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0 dark:border-slate-700 dark:bg-slate-800"
          >
            <Trash2 className="w-3 h-3" />
            Remover
          </button>
        )}
      </div>

      {/* Mode Switch: Computer Upload vs Web URL */}
      <div className="inline-flex p-0.5 rounded-lg bg-zinc-200/70 border border-zinc-200 dark:bg-slate-900/60 dark:border-slate-700">
        <button
          type="button"
          onClick={() => {
            setSourceTab('upload');
            setError('');
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
            sourceTab === 'upload'
              ? 'bg-white text-zinc-900 shadow-xs dark:bg-slate-700 dark:text-white'
              : 'text-zinc-600 hover:text-zinc-900 dark:text-slate-400 dark:hover:text-white'
          }`}
        >
          <Upload className="w-3 h-3" />
          Do Computador
        </button>
        <button
          type="button"
          onClick={() => {
            setSourceTab('url');
            if (!isDataUri && value) setUrlDraft(value);
            setError('');
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
            sourceTab === 'url'
              ? 'bg-white text-zinc-900 shadow-xs dark:bg-slate-700 dark:text-white'
              : 'text-zinc-600 hover:text-zinc-900 dark:text-slate-400 dark:hover:text-white'
          }`}
        >
          <Globe className="w-3 h-3" />
          Pela Web (URL)
        </button>
      </div>

      {/* Upload Input or Web URL Input */}
      {sourceTab === 'upload' ? (
        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={handleFileSelected}
            className="hidden"
          />
          <button
            type="button"
            disabled={processing}
            onClick={() => fileInputRef.current?.click()}
            className="w-full rounded-xl border-2 border-dashed border-zinc-300 bg-white/85 hover:border-zinc-500 hover:bg-white px-4 py-3 text-center transition-colors cursor-pointer disabled:opacity-60 dark:border-slate-600 dark:bg-slate-900/50 dark:hover:border-slate-400"
          >
            <div className="flex flex-col items-center gap-1">
              <Upload className="w-4 h-4 text-zinc-500 dark:text-slate-400" />
              <span className="text-xs font-semibold text-zinc-800 dark:text-slate-100">
                {processing
                  ? 'Otimizando imagem...'
                  : value && isDataUri
                    ? 'Clique para substituir a imagem enviada'
                    : 'Clique para escolher uma imagem do computador'}
              </span>
              <span className="text-[10px] text-zinc-500 dark:text-slate-400">{uploadHint}</span>
            </div>
          </button>
        </div>
      ) : (
        <div className="space-y-1">
          <input
            type="url"
            value={urlDraft}
            onChange={(e) => handleUrlChange(e.target.value)}
            placeholder={urlPlaceholder}
            className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
          <p className="text-[10px] text-zinc-500 dark:text-slate-400">
            Cole o endereço direto da imagem (https://...).
          </p>
        </div>
      )}

      {error && <p className="text-[11px] font-medium text-rose-600">{error}</p>}

      {/* Live Preview Area */}
      <div className="rounded-lg border border-zinc-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/60">
        {variant === 'banner' ? (
          <div className="space-y-2">
            <div className="relative h-28 w-full overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100 flex items-center justify-center dark:border-slate-700 dark:bg-slate-800">
              {value ? (
                <img src={value} alt="Pré-visualização do Banner" className="h-full w-full object-cover" />
              ) : (
                <div className="flex flex-col items-center gap-1 text-zinc-400">
                  <ImageIcon className="w-6 h-6" />
                  <span className="text-[11px]">Nenhuma imagem de banner selecionada</span>
                </div>
              )}
            </div>
            <p className="text-[10px] text-zinc-500 dark:text-slate-400">
              {value
                ? isDataUri
                  ? 'Banner carregado do computador (salvo no banco deste ID)'
                  : 'Banner carregado via URL externa'
                : 'Recomendado: foto horizontal de alta qualidade (ex.: 1400×600)'}
            </p>
          </div>
        ) : variant === 'product' ? (
          <div className="flex items-center gap-3">
            <div className="h-16 w-16 rounded-lg border border-zinc-200 bg-zinc-50 flex items-center justify-center overflow-hidden shrink-0 dark:border-slate-700 dark:bg-slate-800">
              {value ? (
                <img src={value} alt="Prévia do Produto" className="h-full w-full object-cover" />
              ) : (
                <ImageIcon className="w-6 h-6 text-zinc-300" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-zinc-800 dark:text-slate-100 truncate">
                {value ? 'Foto do Produto pronta' : 'Nenhuma foto selecionada'}
              </p>
              <p className="text-[10px] text-zinc-500 dark:text-slate-400">
                {value
                  ? isDataUri
                    ? 'Imagem carregada do computador (salva no catálogo deste ID)'
                    : 'Imagem carregada pela web (URL)'
                  : 'Exibida nos cards da loja virtual, vitrine e orçamento PDF'}
              </p>
            </div>
          </div>
        ) : variant === 'artwork' ? (
          <div className="flex items-center gap-3">
            <div className="h-16 w-16 rounded-lg border border-zinc-200 bg-zinc-50 flex items-center justify-center overflow-hidden shrink-0 dark:border-slate-700 dark:bg-slate-800">
              {value ? (
                <img src={value} alt="Prévia da Arte" className="h-full w-full object-cover" />
              ) : (
                <ImageIcon className="w-6 h-6 text-zinc-300" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-zinc-800 dark:text-slate-100 truncate">
                {value ? 'Imagem da Arte carregada' : 'Nenhuma imagem de arte selecionada'}
              </p>
              <p className="text-[10px] text-zinc-500 dark:text-slate-400">
                {value
                  ? isDataUri
                    ? 'Imagem enviada do computador / celular'
                    : 'Imagem vinculada pela web (URL)'
                  : 'Você pode carregar do computador ou colar um link da web'}
              </p>
            </div>
          </div>
        ) : variant === 'logo' ? (
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-12 min-w-[48px] max-w-[160px] rounded-lg border border-zinc-200 bg-zinc-50 px-2 flex items-center justify-center overflow-hidden shrink-0">
              {value ? (
                <img
                  src={value}
                  alt={`Logo ${companyName}`}
                  className="max-h-10 max-w-full object-contain"
                />
              ) : (
                <ImageIcon className="w-5 h-5 text-zinc-300" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-zinc-800 dark:text-slate-100 truncate">
                {value ? 'Pré-visualização do Logotipo' : 'Nenhum logotipo configurado'}
              </p>
              <p className="text-[10px] text-zinc-500 dark:text-slate-400">
                {value
                  ? isDataUri
                    ? 'Arquivo carregado do computador (salvo no banco deste ID)'
                    : 'Carregado via URL externa'
                  : 'Será exibido no cabeçalho da loja, menu lateral, login e PDFs'}
              </p>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="inline-flex items-center gap-1.5 rounded-t-lg border border-zinc-200 bg-zinc-100 px-2.5 py-1.5 text-[11px] text-zinc-700 max-w-[175px]">
                {value ? (
                  <img
                    src={value}
                    alt="Favicon"
                    className="w-4 h-4 rounded-xs object-contain shrink-0"
                  />
                ) : (
                  <Globe className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                )}
                <span className="truncate font-medium">{companyName || 'Sistema'}</span>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="w-11 h-11 rounded-[12px] border border-zinc-200 bg-zinc-50 shadow-xs flex items-center justify-center overflow-hidden shrink-0">
                {value ? (
                  <img src={value} alt="Ícone do App" className="w-full h-full object-cover" />
                ) : (
                  <MonitorSmartphone className="w-5 h-5 text-zinc-300" />
                )}
              </div>
              <div>
                <p className="text-[11px] font-semibold text-zinc-800 dark:text-slate-100">
                  Ícone PC · Android · iOS
                </p>
                <p className="text-[10px] text-zinc-500 dark:text-slate-400">
                  {value ? 'Favicon e App PWA ativos' : 'Padrão do sistema'}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
