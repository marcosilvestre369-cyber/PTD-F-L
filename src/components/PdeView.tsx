import React, { useState, useEffect, useRef } from 'react';
import { Collaborator, Article, PdeRequest, PdeStatus } from '../types/index.ts';
import { api } from '../services/api.ts';
import { getTodayDateString } from '../utils/date.ts';
import { exportSinglePdeA4Pdf } from '../utils/pdfExport.ts';
import {
  Apple,
  Sprout,
  Plus,
  Search,
  Camera,
  Upload,
  X,
  CheckCircle2,
  AlertTriangle,
  Eye,
  Trash2,
  History,
  Info,
  Download,
  Printer,
} from 'lucide-react';
import emptyProduceBanner from '../assets/images/fresh_produce_empty_banner_1796066675897.jpg';

interface PdeViewProps {
  currentUser: Collaborator;
  selectedDate: string;
}

const DEFECT_REASONS = [
  'Bolor / Podridão ativa',
  'Peso não conforme com ficha técnica',
  'Amadurecimento excessivo / Fruta passada',
  'Danos mecânicos / Esmagamento no transporte',
  'Presença de pragas / Insetos',
  'Temperatura de transporte inadequada',
  'Falta de frescura / Desidratação severa',
  'Outro defeito de qualidade',
];

export const PdeView: React.FC<PdeViewProps> = ({ currentUser }) => {
  const isAdmin = currentUser.role === 'ADMIN';
  const canDecide = isAdmin || currentUser.role === 'ADMIN_2' || currentUser.role === 'GESTOR_STOCKS_PDE';
  const canCreate = currentUser.role !== 'GESTOR_STOCKS_PDE';

  const [pdes, setPdes] = useState<PdeRequest[]>([]);
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('TODOS');
  const [myOnlyFilter, setMyOnlyFilter] = useState(false);

  // Modal Novo PDE
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedArticle, setSelectedArticle] = useState<Article | null>(null);
  const [articleSearch, setArticleSearch] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [quantityUnits, setQuantityUnits] = useState<string>('');

  // Data de hoje em formato YYYY-MM-DD (Lisboa)
  const todayStr = getTodayDateString();
  const [arrivalDate, setArrivalDate] = useState(todayStr);
  const [expirationDate, setExpirationDate] = useState('');
  const [defectReason, setDefectReason] = useState(DEFECT_REASONS[0]);
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Modal de Resolução (Admin / Gestor)
  const [resolvingPde, setResolvingPde] = useState<PdeRequest | null>(null);
  const [resolutionStatus, setResolutionStatus] = useState<PdeStatus>('RESOLVIDO');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [resolvingLoading, setResolvingLoading] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);

  // Modal Seguro de Confirmação de Eliminação
  const [deleteTargetPde, setDeleteTargetPde] = useState<PdeRequest | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  // Modal Visualização de Foto
  const [lightboxPhoto, setLightboxPhoto] = useState<string | null>(null);

  // Modal Histórico de Alterações do PDE
  const [historyPde, setHistoryPde] = useState<PdeRequest | null>(null);

  // Refs de câmara e ficheiro
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Carregar catálogo de artigos apenas uma vez ao montar
  useEffect(() => {
    const controller = new AbortController();
    api.getArticles(false, controller.signal)
      .then(setArticles)
      .catch(err => {
        if (!api.isAbortError(err)) {
          console.error('Erro ao carregar artigos:', err);
        }
      });
    return () => controller.abort();
  }, []);

  const loadPdes = async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const pdeList = await api.getPdes(
        {
          status: statusFilter !== 'TODOS' ? statusFilter : undefined,
          myOnly: myOnlyFilter,
        },
        signal
      );
      setPdes(pdeList);
    } catch (err) {
      if (!api.isAbortError(err)) {
        console.error('Erro ao carregar PDEs:', err);
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    loadPdes(controller.signal);
    return () => controller.abort();
  }, [statusFilter, myOnlyFilter]);

  // Filtragem de artigos para seleção no formulário
  const filteredArticles = articleSearch.trim()
    ? articles
        .filter(
          a =>
            a.sku.toLowerCase().includes(articleSearch.toLowerCase()) ||
            a.description.toLowerCase().includes(articleSearch.toLowerCase()) ||
            (a.category && a.category.toLowerCase().includes(articleSearch.toLowerCase()))
        )
        .slice(0, 15)
    : articles.slice(0, 12);

  // Compressão automática de imagens no cliente para garantir gravação fiável no Firestore (<1 MiB)
  const compressImageToDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Falha ao ler imagem.'));
      reader.onload = e => {
        const rawUrl = e.target?.result as string;
        if (!rawUrl) {
          reject(new Error('Imagem vazia.'));
          return;
        }
        const img = new Image();
        img.onerror = () => resolve(rawUrl);
        img.onload = () => {
          try {
            const MAX_DIM = 1024;
            let { width, height } = img;
            if (width > MAX_DIM || height > MAX_DIM) {
              if (width >= height) {
                height = Math.round((height * MAX_DIM) / width);
                width = MAX_DIM;
              } else {
                width = Math.round((width * MAX_DIM) / height);
                height = MAX_DIM;
              }
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(rawUrl);
              return;
            }
            ctx.drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL('image/jpeg', 0.68));
          } catch {
            resolve(rawUrl);
          }
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    });

  // Tratamento e compressão de imagens para base64
  const handlePhotoFiles = async (files: FileList | null) => {
    if (!files) return;
    const remainingSlots = 5 - photos.length;
    if (remainingSlots <= 0) {
      setFormError('Limite máximo de 5 fotografias atingido.');
      return;
    }

    const filesToProcess = Array.from(files)
      .filter(file => file.type.startsWith('image/'))
      .slice(0, remainingSlots);

    for (const file of filesToProcess) {
      try {
        const compressed = await compressImageToDataUrl(file);
        setPhotos(prev => (prev.length >= 5 ? prev : [...prev, compressed]));
      } catch (err) {
        console.error('Erro ao processar foto do PDE:', err);
      }
    }
  };

  const removePhoto = (index: number) => {
    setPhotos(prev => prev.filter((_, i) => i !== index));
  };

  // Descarregar fotografia do PDE
  const handleDownloadPhoto = (photoDataUrl: string, filename?: string) => {
    try {
      const link = document.createElement('a');
      link.href = photoDataUrl;
      link.download = filename || `PDE_foto_${Date.now()}.jpg`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error('Erro ao descarregar fotografia:', err);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!selectedArticle) {
      setFormError('Selecione um artigo do catálogo da secção.');
      return;
    }

    if (!batchNumber.trim()) {
      setFormError('Indique o número do lote do artigo.');
      return;
    }

    if (arrivalDate !== todayStr) {
      setFormError(
        `O pedido de PDE só é válido se o artigo tiver chegado no próprio dia (${todayStr}). A data indicada (${arrivalDate}) não corresponde ao dia de hoje.`
      );
      return;
    }

    if (!expirationDate) {
      setFormError('Indique a data de validade do artigo.');
      return;
    }

    let parsedQuantityUnits: number | undefined;
    if (quantityUnits.trim() !== '') {
      const qty = Number(quantityUnits);
      if (!Number.isInteger(qty) || qty <= 0) {
        setFormError('A quantidade em unidades deve ser um número inteiro superior a zero.');
        return;
      }
      parsedQuantityUnits = qty;
    }

    setSubmitting(true);
    try {
      await api.createPde({
        articleId: selectedArticle.id,
        batchNumber: batchNumber.trim().toUpperCase(),
        arrivalDate,
        expirationDate,
        quantityUnits: parsedQuantityUnits,
        defectReason,
        notes: notes.trim() || undefined,
        photos,
      });

      setShowCreateModal(false);
      setSelectedArticle(null);
      setArticleSearch('');
      setBatchNumber('');
      setQuantityUnits('');
      setArrivalDate(todayStr);
      setExpirationDate('');
      setNotes('');
      setPhotos([]);
      await loadPdes();
    } catch (err: any) {
      setFormError(err.message || 'Erro ao submeter pedido de PDE.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolveSubmit = async () => {
    if (!resolvingPde) return;
    setResolvingLoading(true);
    setResolveError(null);
    try {
      await api.updatePdeStatus(resolvingPde.id, {
        status: resolutionStatus,
        resolutionNotes: resolutionNotes.trim() || undefined,
      });
      setResolvingPde(null);
      setResolutionNotes('');
      await loadPdes();
    } catch (err: any) {
      setResolveError(err.message || 'Erro ao atualizar estado do PDE.');
    } finally {
      setResolvingLoading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargetPde) return;
    setDeleteLoading(true);
    try {
      await api.deletePde(deleteTargetPde.id);
      setDeleteTargetPde(null);
      await loadPdes();
    } catch (err: any) {
      setFormError(err.message || 'Erro ao apagar registo de PDE.');
    } finally {
      setDeleteLoading(false);
    }
  };

  // Filtragem local por texto de pesquisa
  const displayPdes = pdes.filter(p => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      p.sku.toLowerCase().includes(q) ||
      p.articleDescription.toLowerCase().includes(q) ||
      p.batchNumber.toLowerCase().includes(q) ||
      p.submittedByName.toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-5">
      {/* Cabeçalho da Aba PDE */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-line pb-4">
        <div className="flex items-start sm:items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-primary text-on-primary flex items-center justify-center shadow-xs shrink-0">
            <Apple className="w-5 h-5" />
          </span>
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-on-surface tracking-tight">
              PDE · Pedidos de Qualidade
            </h1>
            <p className="text-xs sm:text-sm text-on-surface-muted mt-0.5">
              Controlo de anomalias na receção de mercadoria. Válido apenas para artigos chegados no próprio dia.
            </p>
          </div>
        </div>

        {canCreate && (
          <button
            onClick={() => {
              setShowCreateModal(true);
              setArrivalDate(todayStr);
              setQuantityUnits('');
              setFormError(null);
            }}
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm text-on-primary bg-primary hover:bg-primary-hover active:scale-95 transition-all shadow-xs cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Pedido de PDE</span>
          </button>
        )}
      </div>

      {/* Barra de Filtros e Pesquisa Integrada (estilo Stocks) */}
      <div className="bg-surface-card/90 backdrop-blur-md rounded-2xl border border-line p-3 sm:p-4 shadow-2xs space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Caixa de Pesquisa */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-on-surface-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Pesquisar por SKU, artigo, lote ou colaborador..."
              className="w-full pl-9 pr-3 py-2 bg-surface-container border border-line rounded-xl text-xs text-on-surface font-medium focus:bg-surface-card focus:outline-none focus:ring-2 focus:ring-amber-brand"
            />
          </div>

          {/* Filtros de Estado e Meus Pedidos */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3">
            <div className="flex-1 sm:flex-initial flex items-center gap-1.5 bg-surface-container border border-line rounded-xl px-2.5 py-1.5">
              <span className="text-[11px] sm:text-xs text-on-surface-muted font-semibold whitespace-nowrap">Estado:</span>
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className="w-full sm:w-auto bg-transparent border-none text-[11px] sm:text-xs text-on-surface font-bold focus:outline-none cursor-pointer"
              >
                <option value="TODOS" className="bg-surface-card text-on-surface">Todos</option>
                <option value="PENDENTE" className="bg-surface-card text-on-surface">Pendentes</option>
                <option value="RESOLVIDO" className="bg-surface-card text-on-surface">Resolvidos</option>
                <option value="NAO_CONSIDERADO" className="bg-surface-card text-on-surface">Não considerados</option>
              </select>
            </div>

            {canCreate && (
              <label className="flex items-center gap-1.5 text-[11px] sm:text-xs text-on-surface font-semibold cursor-pointer whitespace-nowrap bg-surface-container px-2.5 py-1.5 rounded-xl border border-line">
                <input
                  type="checkbox"
                  checked={myOnlyFilter}
                  onChange={e => setMyOnlyFilter(e.target.checked)}
                  className="rounded accent-amber-brand cursor-pointer"
                />
                <span>Apenas Meus</span>
              </label>
            )}

            {(statusFilter !== 'TODOS' || searchQuery || myOnlyFilter) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('TODOS');
                  setSearchQuery('');
                  setMyOnlyFilter(false);
                }}
                className="text-xs text-amber-ink hover:text-on-surface font-bold underline cursor-pointer px-2 py-1"
              >
                Limpar
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Lista / Tabela de Pedidos de PDE */}
      <div className="bg-surface-card border border-line rounded-2xl shadow-2xs overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-xs font-semibold text-on-surface-muted">
            A carregar pedidos de PDE...
          </div>
        ) : displayPdes.length === 0 ? (
          <div className="py-12 px-4 text-center text-on-surface-muted space-y-3">
            <div className="relative mx-auto w-full max-w-xs h-28 rounded-2xl overflow-hidden border border-line bg-surface-container">
              <img
                src={emptyProduceBanner}
                alt="Controlo de qualidade de frutas e legumes"
                className="w-full h-full object-cover opacity-85"
                onError={e => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-surface-card/70 via-transparent to-transparent flex items-end justify-center pb-2.5">
                <span className="w-8 h-8 rounded-full bg-surface-card/90 border border-line flex items-center justify-center text-primary shadow-xs">
                  <Sprout className="w-4 h-4" />
                </span>
              </div>
            </div>
            <div className="space-y-1">
              <p className="text-sm font-bold text-on-surface">Nenhum pedido de PDE encontrado</p>
              {canCreate && (
                <p className="text-xs text-on-surface-subtle">
                  Clique em "Novo Pedido de PDE" para registar uma anomalia de qualidade na receção.
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="divide-y divide-line-subtle">
            {displayPdes.map(pde => {
              const isResolved = pde.status === 'RESOLVIDO';
              const isPending = pde.status === 'PENDENTE';
              const isNotConsidered = pde.status === 'NAO_CONSIDERADO';

              return (
                <div
                  key={pde.id}
                  className="p-4 sm:p-5 hover:bg-surface-container/50 transition-colors flex flex-col md:flex-row md:items-start justify-between gap-4"
                >
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-black text-on-surface bg-surface-container px-2 py-0.5 rounded-md border border-line">
                        SKU {pde.sku}
                      </span>
                      <span className="text-sm font-bold text-on-surface truncate">
                        {pde.articleDescription}
                      </span>
                      {pde.category && (
                        <span className="text-[11px] font-semibold text-amber-ink bg-amber-tint border border-amber-border px-2 py-0.5 rounded-md">
                          {pde.category}
                        </span>
                      )}

                      {/* Badge de Estado */}
                      <span
                        className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${
                          isResolved
                            ? 'bg-success-tint text-success-ink border-success-border'
                            : isPending
                            ? 'bg-danger-tint text-danger-ink border-danger-border'
                            : isNotConsidered
                            ? 'bg-surface-container text-on-surface-muted border-line'
                            : 'bg-surface-container text-on-surface border-line'
                        }`}
                      >
                        {isNotConsidered ? 'NÃO CONSIDERADO' : pde.status}
                      </span>
                    </div>

                    {/* Dados de lote, quantidade e datas */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                      <div className="bg-surface-container p-2 rounded-lg border border-line">
                        <span className="block text-[10px] text-on-surface-muted font-semibold">LOTE</span>
                        <span className="font-mono font-bold text-on-surface">{pde.batchNumber}</span>
                      </div>
                      <div className="bg-surface-container p-2 rounded-lg border border-line">
                        <span className="block text-[10px] text-on-surface-muted font-semibold">QUANTIDADE</span>
                        <span className="font-mono font-bold text-on-surface">
                          {pde.quantityUnits ? `${pde.quantityUnits} un.` : '—'}
                        </span>
                      </div>
                      <div className="bg-surface-container p-2 rounded-lg border border-line">
                        <span className="block text-[10px] text-on-surface-muted font-semibold">CHEGADA</span>
                        <span className="font-bold text-on-surface">{pde.arrivalDate}</span>
                      </div>
                      <div className="bg-surface-container p-2 rounded-lg border border-line">
                        <span className="block text-[10px] text-on-surface-muted font-semibold">VALIDADE</span>
                        <span className="font-bold text-on-surface">{pde.expirationDate}</span>
                      </div>
                      <div className="bg-surface-container p-2 rounded-lg border border-line col-span-2 sm:col-span-1">
                        <span className="block text-[10px] text-on-surface-muted font-semibold">MOTIVO</span>
                        <span className="font-bold text-on-surface truncate block" title={pde.defectReason}>{pde.defectReason}</span>
                      </div>
                    </div>

                    {pde.notes && (
                      <p className="text-xs text-on-surface-muted bg-surface-container p-2.5 rounded-lg border border-line">
                        <strong className="text-on-surface">Observações:</strong> {pde.notes}
                      </p>
                    )}

                    {/* Fotografias */}
                    {pde.photos && pde.photos.length > 0 ? (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5 text-xs text-on-surface-muted font-semibold">
                            <Camera className="w-3.5 h-3.5 text-amber-ink" />
                            <span>Fotografias do Artigo ({pde.photos.length}/5)</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              pde.photos.forEach((ph, idx) => {
                                setTimeout(() => {
                                  handleDownloadPhoto(ph, `PDE_${pde.sku}_${pde.batchNumber}_foto_${idx + 1}.jpg`);
                                }, idx * 250);
                              });
                            }}
                            className="flex items-center gap-1 text-[11px] font-bold text-on-surface hover:bg-surface-hover bg-surface-container px-2.5 py-1 rounded-lg border border-line transition-colors cursor-pointer"
                            title="Descarregar todas as fotos deste pedido"
                          >
                            <Download className="w-3 h-3 text-amber-ink" />
                            <span>Descarregar Fotos ({pde.photos.length})</span>
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {pde.photos.map((photo, idx) => (
                            <div key={idx} className="relative group w-14 h-14 rounded-lg overflow-hidden border border-line shadow-2xs">
                              <button
                                type="button"
                                onClick={() => setLightboxPhoto(photo)}
                                className="w-full h-full cursor-pointer block"
                                title="Ver foto ampliada"
                              >
                                <img src={photo} alt={`Foto ${idx + 1}`} className="w-full h-full object-cover" />
                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                  <Eye className="w-4 h-4 text-white" />
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDownloadPhoto(photo, `PDE_${pde.sku}_${pde.batchNumber}_foto_${idx + 1}.jpg`);
                                }}
                                title="Descarregar foto"
                                className="absolute bottom-0.5 right-0.5 p-1 bg-black/70 hover:bg-amber-brand hover:text-on-secondary text-white rounded transition-colors cursor-pointer opacity-90 group-hover:opacity-100 shadow-xs"
                              >
                                <Download className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : isResolved || isNotConsidered ? (
                      <div
                        className={`text-[11px] italic p-2 rounded-lg border flex items-center gap-1.5 ${
                          isResolved
                            ? 'text-success-ink bg-success-tint/60 border-success-border'
                            : 'text-on-surface-muted bg-surface-container border-line'
                        }`}
                      >
                        <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${isResolved ? 'text-success' : 'text-on-surface-subtle'}`} />
                        <span>
                          {isResolved
                            ? 'Pedido resolvido: apenas as fotografias foram apagadas da base de dados; o registo e histórico permanecem gravados.'
                            : 'Pedido não considerado: apenas as fotografias foram apagadas da base de dados; o registo e histórico permanecem gravados.'}
                        </span>
                      </div>
                    ) : (
                      <span className="text-[11px] text-on-surface-subtle italic">Sem fotografias anexadas.</span>
                    )}

                    {/* Resolução do Administrador / Gestor */}
                    {pde.resolvedAt && (
                      <div className="bg-amber-tint/70 border border-amber-border p-2.5 rounded-xl text-xs space-y-1 mt-2">
                        <div className="flex items-center justify-between font-bold text-on-surface">
                          <span>
                            Decisão: {isResolved ? 'Resolvido' : isNotConsidered ? 'Não Considerado' : pde.status}
                          </span>
                          <span className="text-[11px] font-normal text-on-surface-muted">
                            {new Date(pde.resolvedAt).toLocaleDateString('pt-PT')}
                          </span>
                        </div>
                        {pde.resolutionNotes && (
                          <p className="text-on-surface-muted font-medium">{pde.resolutionNotes}</p>
                        )}
                        <span className="text-[10px] text-on-surface-subtle block">
                          Tratado por: <strong className="text-on-surface-muted">{pde.resolvedByName}</strong> ({pde.resolvedByNumber})
                        </span>
                      </div>
                    )}

                    <div className="text-[10px] text-on-surface-subtle pt-1">
                      Submetido por: <strong className="text-on-surface-muted">{pde.submittedByName}</strong> ({pde.submittedByNumber}) em{' '}
                      {new Date(pde.submittedAt).toLocaleString('pt-PT')}
                    </div>
                  </div>

                  {/* Ações: Gerar PDE A4, Histórico, Gestor/Admin decide, Utilizador/Admin apaga */}
                  <div className="flex flex-wrap sm:flex-col items-center gap-2 shrink-0 pt-2 md:pt-0">
                    <button
                      type="button"
                      onClick={() => exportSinglePdeA4Pdf(pde)}
                      title="Gerar e imprimir Ficha PDE em formato A4"
                      className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-amber-ink bg-amber-tint hover:bg-amber-brand/25 border border-amber-border transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Ficha PDE (A4)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setHistoryPde(pde)}
                      title="Ver histórico de alterações deste pedido de PDE"
                      className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-on-surface-muted hover:text-on-surface bg-surface-container hover:bg-surface-hover border border-line transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>Histórico</span>
                    </button>

                    {canDecide && (
                      <button
                        onClick={() => {
                          setResolvingPde(pde);
                          setResolutionStatus(pde.status === 'NAO_CONSIDERADO' ? 'NAO_CONSIDERADO' : 'RESOLVIDO');
                          setResolutionNotes(pde.resolutionNotes || '');
                          setResolveError(null);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold text-on-primary bg-primary hover:bg-primary-hover transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Gerir / Decidir
                      </button>
                    )}

                    {(canDecide || pde.submittedByNumber === currentUser.mecanographicNumber) && (
                      <button
                        onClick={() => setDeleteTargetPde(pde)}
                        title={canDecide ? "Apagar registo de PDE" : "Apagar o meu pedido de PDE"}
                        className="p-1.5 rounded-lg text-danger-ink hover:bg-danger-tint border border-danger-border transition-colors cursor-pointer flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="text-[11px] font-bold sm:hidden">Apagar</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal: Novo Pedido de PDE */}
      {canCreate && showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
          <div className="bg-surface-card rounded-3xl border border-line shadow-xl w-full max-w-2xl my-6 overflow-hidden">
            <div className="p-4 sm:p-5 bg-surface-container border-b border-line flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-primary text-on-primary flex items-center justify-center shrink-0">
                  <Apple className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-on-surface">
                    Novo Pedido de PDE (Qualidade)
                  </h3>
                  <p className="text-xs text-on-surface-muted">
                    Registo oficial de anomalia de receção por artigo
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-on-surface-muted hover:text-on-surface hover:bg-surface-hover transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-4 sm:p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              {formError && (
                <div className="p-3 bg-danger-tint border border-danger-border rounded-xl text-xs font-semibold text-danger-ink flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              {/* 1. Seleção do Artigo do Catálogo */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-on-surface uppercase tracking-wider">
                  Artigo da Secção *
                </label>
                {selectedArticle ? (
                  <div className="p-3 bg-surface-container border border-amber-border rounded-xl flex items-center justify-between">
                    <div>
                      <span className="font-mono text-xs font-black text-amber-ink mr-2 bg-amber-tint px-1.5 py-0.5 rounded border border-amber-border">
                        SKU {selectedArticle.sku}
                      </span>
                      <strong className="text-sm text-on-surface">{selectedArticle.description}</strong>
                      <span className="text-xs text-on-surface-muted block mt-0.5">
                        {selectedArticle.category || 'Geral'} · Unidade: {selectedArticle.unit}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedArticle(null)}
                      className="text-xs font-bold text-danger-ink bg-danger-tint hover:bg-danger-border/40 border border-danger-border px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                    >
                      Alterar
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="w-4 h-4 text-on-surface-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={articleSearch}
                        onChange={e => setArticleSearch(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 text-xs bg-surface-container border border-line rounded-xl text-on-surface font-medium focus:bg-surface-card focus:ring-2 focus:ring-amber-brand focus:outline-none"
                      />
                    </div>
                    <div className="max-h-36 overflow-y-auto divide-y divide-line-subtle border border-line rounded-xl bg-surface-card shadow-2xs">
                      {filteredArticles.map(art => (
                        <button
                          key={art.id}
                          type="button"
                          onClick={() => {
                            setSelectedArticle(art);
                            setArticleSearch('');
                          }}
                          className="w-full text-left p-2.5 hover:bg-surface-container transition-colors flex items-center justify-between text-xs cursor-pointer"
                        >
                          <div>
                            <span className="font-mono font-bold text-on-surface mr-2">{art.sku}</span>
                            <span className="font-semibold text-on-surface">{art.description}</span>
                          </div>
                          <span className="text-[10px] text-on-surface-muted bg-surface-container px-1.5 py-0.5 rounded border border-line">
                            {art.category || 'Geral'}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Lote, Validade e Quantidade (Unidades) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-on-surface uppercase tracking-wider">
                    Lote do Artigo *
                  </label>
                  <input
                    type="text"
                    required
                    value={batchNumber}
                    onChange={e => setBatchNumber(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-surface-container border border-line rounded-xl text-on-surface font-mono font-bold focus:bg-surface-card focus:ring-2 focus:ring-amber-brand focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold text-on-surface uppercase tracking-wider">
                    Validade do Artigo *
                  </label>
                  <input
                    type="date"
                    required
                    value={expirationDate}
                    onChange={e => setExpirationDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-surface-container border border-line rounded-xl text-on-surface font-bold focus:bg-surface-card focus:ring-2 focus:ring-amber-brand focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold text-on-surface uppercase tracking-wider">
                    Quantidade (Unidades)
                  </label>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    value={quantityUnits}
                    onChange={e => setQuantityUnits(e.target.value)}
                    placeholder="Ex: 12"
                    className="w-full px-3 py-2 text-xs bg-surface-container border border-line rounded-xl text-on-surface font-mono font-bold focus:bg-surface-card focus:ring-2 focus:ring-amber-brand focus:outline-none"
                  />
                </div>
              </div>

              {/* 3. Dia em que Chegou */}
              <div className="space-y-1.5 bg-surface-container border border-line p-3 rounded-2xl">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-on-surface uppercase tracking-wider">
                    Dia em que Chegou (Data de Receção) *
                  </label>
                  <span className="text-[10px] font-bold text-amber-ink bg-amber-tint border border-amber-border px-2 py-0.5 rounded-full">
                    Hoje: {todayStr}
                  </span>
                </div>
                <input
                  type="date"
                  required
                  value={arrivalDate}
                  onChange={e => setArrivalDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-surface-card border border-line rounded-xl text-on-surface font-bold focus:ring-2 focus:ring-amber-brand focus:outline-none"
                />

                {arrivalDate === todayStr ? (
                  <p className="text-[11px] text-success-ink font-medium flex items-center gap-1.5 pt-0.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
                    <span>Conforme as regras da secção: o artigo chegou no próprio dia ({todayStr}).</span>
                  </p>
                ) : (
                  <p className="text-[11px] text-danger-ink font-bold flex items-center gap-1.5 pt-0.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-danger shrink-0" />
                    <span>Atenção: O PDE só é válido para artigos chegados no próprio dia ({todayStr}).</span>
                  </p>
                )}
              </div>

              {/* 4. Motivo do PDE de Qualidade */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-on-surface uppercase tracking-wider">
                  Motivo de Qualidade *
                </label>
                <select
                  value={defectReason}
                  onChange={e => setDefectReason(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-surface-container border border-line rounded-xl text-on-surface font-semibold focus:bg-surface-card focus:ring-2 focus:ring-amber-brand focus:outline-none cursor-pointer"
                >
                  {DEFECT_REASONS.map(reason => (
                    <option key={reason} value={reason} className="bg-surface-card text-on-surface">
                      {reason}
                    </option>
                  ))}
                </select>
              </div>

              {/* 5. Observações */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-on-surface uppercase tracking-wider">
                  Observações Adicionais
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-surface-container border border-line rounded-xl text-on-surface font-medium focus:bg-surface-card focus:ring-2 focus:ring-amber-brand focus:outline-none"
                />
              </div>

              {/* 6. Fotografias */}
              <div className="space-y-2 pt-1 border-t border-line">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-on-surface uppercase tracking-wider">
                    Fotografias de Evidência ({photos.length} / 5)
                  </label>
                  <span className="text-[10px] text-on-surface-muted font-medium">Máximo: 5 fotos</span>
                </div>

                {photos.length < 5 && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="flex items-center justify-center gap-2 p-3 rounded-xl border border-dashed border-line bg-surface-container hover:bg-surface-hover transition-colors text-xs font-bold text-on-surface cursor-pointer"
                    >
                      <Camera className="w-4 h-4 text-amber-ink" />
                      <span>Tirar Foto Agora</span>
                    </button>
                    <input
                      ref={cameraInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={e => handlePhotoFiles(e.target.files)}
                    />

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex items-center justify-center gap-2 p-3 rounded-xl border border-dashed border-line bg-surface-container hover:bg-surface-hover transition-colors text-xs font-bold text-on-surface cursor-pointer"
                    >
                      <Upload className="w-4 h-4 text-amber-ink" />
                      <span>Carregar Ficheiro</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={e => handlePhotoFiles(e.target.files)}
                    />
                  </div>
                )}

                {photos.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {photos.map((photo, idx) => (
                      <div key={idx} className="relative w-16 h-16 rounded-xl overflow-hidden border border-line shadow-2xs group">
                        <img src={photo} alt={`Miniatura ${idx + 1}`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => removePhoto(idx)}
                          className="absolute top-1 right-1 p-1 bg-black/70 rounded-full text-white hover:bg-danger transition-colors cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="bg-surface-container p-2.5 rounded-xl border border-line text-[11px] text-on-surface-muted space-y-0.5">
                  <p className="font-semibold text-on-surface flex items-center gap-1">
                    <Info className="w-3.5 h-3.5 text-amber-ink" />
                    <span>Privacidade & Armazenamento:</span>
                  </p>
                  <p>
                    As fotografias são guardadas na base de dados para análise e são <strong>automaticamente apagadas</strong> quando o pedido passar a <strong>Resolvido</strong> ou <strong>Não Considerado</strong>, mantendo-se integralmente gravado o histórico do pedido.
                  </p>
                </div>
              </div>

              {/* Botões do Rodapé do Formulário */}
              <div className="flex items-center justify-end gap-2 pt-4 border-t border-line">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-on-surface-muted hover:bg-surface-container transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting || arrivalDate !== todayStr || !selectedArticle}
                  className="px-5 py-2 rounded-xl text-xs font-bold text-on-primary bg-primary hover:bg-primary-hover disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-xs cursor-pointer"
                >
                  {submitting ? 'A submeter...' : 'Submeter Pedido de PDE'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Decisão e Resolução (Administrador / Gestor) */}
      {resolvingPde && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-surface-card rounded-3xl border border-line shadow-xl w-full max-w-lg overflow-hidden">
            <div className="p-4 sm:p-5 bg-surface-container border-b border-line flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-primary text-on-primary flex items-center justify-center shrink-0">
                  <Apple className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-on-surface">
                    Decisão do Pedido de PDE
                  </h3>
                  <p className="text-xs text-on-surface-muted font-mono">
                    SKU {resolvingPde.sku} · Lote: {resolvingPde.batchNumber}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setResolvingPde(null)}
                className="p-1.5 rounded-lg text-on-surface-muted hover:text-on-surface hover:bg-surface-hover transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-4">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-on-surface uppercase tracking-wider">
                  Decisão de Estado *
                </label>
                <select
                  value={resolutionStatus}
                  onChange={e => setResolutionStatus(e.target.value as PdeStatus)}
                  className="w-full px-3 py-2 text-xs bg-surface-container border border-line rounded-xl text-on-surface font-bold focus:bg-surface-card focus:ring-2 focus:ring-amber-brand focus:outline-none cursor-pointer"
                >
                  <option value="RESOLVIDO">RESOLVIDO (Concluir, apagar fotos e manter histórico)</option>
                  <option value="NAO_CONSIDERADO">NÃO CONSIDERADO (Apagar fotos e manter histórico)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-on-surface uppercase tracking-wider">
                  Tratado por:
                </label>
                <div className="w-full px-3 py-2 text-xs bg-surface-container border border-line rounded-xl text-on-surface font-semibold flex items-center justify-between gap-2">
                  <span>{currentUser.name}</span>
                  <span className="font-mono text-on-surface-muted">
                    Nº {currentUser.mecanographicNumber}
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-on-surface uppercase tracking-wider">
                  Notas de Resolução / Crédito Fornecedor
                </label>
                <textarea
                  rows={3}
                  value={resolutionNotes}
                  onChange={e => setResolutionNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-surface-container border border-line rounded-xl text-on-surface font-medium focus:bg-surface-card focus:ring-2 focus:ring-amber-brand focus:outline-none"
                />
              </div>

              {(resolutionStatus === 'RESOLVIDO' || resolutionStatus === 'NAO_CONSIDERADO') && (
                <div className="p-3 bg-danger-tint border border-danger-border rounded-xl text-xs text-danger-ink space-y-1">
                  <strong className="block font-bold">Aviso de Eliminação de Fotografias:</strong>
                  <p>
                    Ao marcar este pedido como{' '}
                    <strong>{resolutionStatus === 'RESOLVIDO' ? 'RESOLVIDO' : 'NÃO CONSIDERADO'}</strong>, apenas as fotografias associadas serão <strong>apagadas da base de dados</strong>, mantendo integralmente gravado o pedido e o seu histórico.
                  </p>
                </div>
              )}

              {resolveError && (
                <div className="p-3 bg-danger-tint border border-danger-border rounded-xl text-xs text-danger-ink font-semibold">
                  {resolveError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-line">
                <button
                  type="button"
                  onClick={() => {
                    setResolvingPde(null);
                    setResolveError(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-on-surface-muted hover:bg-surface-container transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={resolvingLoading}
                  onClick={handleResolveSubmit}
                  className="px-5 py-2 rounded-xl text-xs font-bold text-on-primary bg-primary hover:bg-primary-hover disabled:opacity-50 transition-all shadow-xs cursor-pointer"
                >
                  {resolvingLoading ? 'A registar decisão...' : 'Confirmar Decisão'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Seguro de Confirmação de Eliminação de PDE */}
      {deleteTargetPde && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-surface-card rounded-2xl max-w-md w-full p-6 shadow-2xl border border-danger-border space-y-4">
            <div className="flex items-center gap-2 text-danger-ink">
              <AlertTriangle className="w-5 h-5 text-danger shrink-0" />
              <h3 className="font-bold text-base">Apagar Pedido de PDE</h3>
            </div>
            <p className="text-xs text-on-surface-muted leading-relaxed">
              Tem a certeza de que pretende eliminar permanentemente o pedido de PDE para o artigo{' '}
              <strong className="text-on-surface">{deleteTargetPde.articleDescription}</strong> (Lote: <span className="font-mono">{deleteTargetPde.batchNumber}</span>)?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-line">
              <button
                type="button"
                disabled={deleteLoading}
                onClick={() => setDeleteTargetPde(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-on-surface-muted hover:bg-surface-container transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleteLoading}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl text-xs font-bold text-on-danger bg-danger hover:bg-danger-hover transition-colors shadow-xs cursor-pointer"
              >
                {deleteLoading ? 'A apagar...' : 'Apagar Definitivamente'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Histórico de Alterações do PDE */}
      {historyPde && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-surface-card rounded-2xl shadow-xl border border-line max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-line">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-amber-ink" />
                <h2 className="text-base font-bold text-on-surface">
                  Histórico do Pedido de PDE
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setHistoryPde(null)}
                className="text-xs text-on-surface-muted hover:text-on-surface cursor-pointer font-bold px-2 py-1"
              >
                Fechar
              </button>
            </div>

            <div className="text-xs text-on-surface font-semibold bg-surface-container p-2.5 rounded-xl border border-line">
              <span className="font-mono text-amber-ink mr-1.5">[{historyPde.sku}]</span>
              <span>{historyPde.articleDescription}</span>
              <span className="block text-[11px] font-normal text-on-surface-muted mt-0.5">
                Lote: <span className="font-mono font-bold text-on-surface">{historyPde.batchNumber}</span>
                {historyPde.quantityUnits ? ` · ${historyPde.quantityUnits} un.` : ''}
              </span>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {(historyPde.history && historyPde.history.length > 0
                ? historyPde.history
                : [
                    {
                      timestamp: historyPde.submittedAt,
                      authorNumber: historyPde.submittedByNumber,
                      authorName: historyPde.submittedByName,
                      action: 'CRIADO',
                      details: `Pedido criado (${historyPde.defectReason}).`,
                    },
                    ...(historyPde.resolvedAt
                      ? [
                          {
                            timestamp: historyPde.resolvedAt,
                            authorNumber: historyPde.resolvedByNumber || '',
                            authorName: historyPde.resolvedByName || 'Gestão',
                            action: historyPde.status,
                            details: historyPde.resolutionNotes || 'Estado atualizado.',
                          },
                        ]
                      : []),
                  ]
              ).map((h, i) => (
                <div key={i} className="text-xs p-3 bg-surface-container rounded-xl border border-line">
                  <div className="flex justify-between gap-2 font-bold text-on-surface">
                    <span>
                      {h.action === 'CRIADO'
                        ? 'Criação do Pedido'
                        : h.action === 'RESOLVIDO'
                        ? 'Resolvido'
                        : h.action === 'NAO_CONSIDERADO'
                        ? 'Não Considerado'
                        : h.action === 'REABERTO'
                        ? 'Reaberto'
                        : h.action}
                    </span>
                    <span className="font-mono text-[11px] text-on-surface-muted shrink-0">
                      {new Date(h.timestamp).toLocaleString('pt-PT')}
                    </span>
                  </div>
                  <div className="text-[11px] text-on-surface-muted mt-0.5">
                    Por: <strong className="text-on-surface">{h.authorName}</strong>
                    {h.authorNumber ? ` (${h.authorNumber})` : ''}
                  </div>
                  <div className="text-[11px] text-on-surface mt-1 italic">{h.details}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Lightbox para Fotografias */}
      {lightboxPhoto && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm">
          <div className="relative max-w-3xl max-h-[90vh] flex flex-col items-center">
            <img src={lightboxPhoto} alt="Visualização PDE" className="max-w-full max-h-[82vh] rounded-2xl object-contain shadow-2xl" />
            <div className="absolute -top-3 -right-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleDownloadPhoto(lightboxPhoto, `PDE_foto_${Date.now()}.jpg`)}
                title="Descarregar fotografia"
                className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-brand text-on-secondary rounded-full shadow-lg hover:opacity-90 transition-opacity cursor-pointer text-xs font-bold"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Descarregar</span>
              </button>
              <button
                onClick={() => setLightboxPhoto(null)}
                className="p-2 bg-surface-card text-on-surface border border-line rounded-full shadow-lg hover:bg-surface-container transition-colors cursor-pointer"
                title="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
