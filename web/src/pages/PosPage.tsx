import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, Package, Search, ShoppingCart, Volume2, VolumeX } from 'lucide-react'
import CartPanel from '../components/CartPanel'
import CheckoutModal from '../components/CheckoutModal'
import PrintTermo from '../components/PrintTermo'
import { useAuth } from '../auth'
import { db } from '../db'
import { brl } from '../format'
import { cartTotals, useCart } from '../store'
import { useOnline } from '../hooks'
import { processOutbox, refreshConfig, selectStore, type ConfigResponse } from '../sync'
import type { ConfigProfile, LocalSale, Product, Refs, SalePayment } from '../types'

const DEFAULT_TERMO = `Declaro, para os devidos fins, que recebi os produtos e/ou contratei os serviços descritos acima e que li, compreendi e concordo com os termos e condições da Zoom Aventura, incluindo as regras de segurança das atividades, estando ciente dos riscos inerentes à prática de atividades de aventura.

Declaro ainda estar apto(a) fisicamente para participar das atividades e me comprometo a seguir todas as orientações dos instrutores e monitores responsáveis.`

export default function PosPage({ storeError }: { storeError: string }) {
  const online = useOnline()
  const user = useAuth((s) => s.profile)!
  const data = useLiveQuery(async () =>
    (await db.meta.get(`lojas:${user.uid}`))?.value as ConfigResponse | undefined, [user.uid])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lojas = data?.lojas.filter((p) => user.role === 'admin' || user.perfil_ids?.includes(p.id)) ?? []
  const active = lojas.find((p) => p.id === data?.perfil?.id)
  const switchStore = async (id: string) => {
    if (!data || busy) return
    const cart = useCart.getState()
    if (cart.itens.length && !window.confirm('Trocar de loja e limpar o carrinho?')) return
    try {
      setBusy(true)
      setError('')
      await selectStore(user.uid, id, data)
      cart.clear()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex h-full flex-col">
      {error && <p role="alert" className="p-3 text-red-400">{error}</p>}
      {data && active?.loja_id ? (
        <div className="min-h-0 flex-1">
          <SalePanel key={active.id} config={active} refs={data.refs} />
        </div>
      ) : (
        <div className="m-auto p-5 text-center text-slate-400">
          {!data ? (!online ? 'Conecte-se para carregar as lojas.' : storeError || error ? 'Falha ao carregar lojas.' : 'Consultando lojas…')
            : !lojas.length ? (user.role === 'admin' ? 'Cadastre uma loja em Config → Lojas e perfis.' : 'Nenhuma loja liberada. Fale com o administrador.')
            : active ? 'Esta loja ainda não lança vendas: vincule-a a uma loja do GestãoClick em Configurações → Lojas.'
            : lojas.length === 1 ? (
              <button disabled={busy || !online} className="rounded-xl bg-brand-500 px-4 py-3 font-bold text-brand-ink disabled:opacity-50"
                onClick={() => void switchStore(lojas[0].id)}>
                {busy ? 'Aguarde…' : `Usar loja ${lojas[0].nome}`}
              </button>
            ) : 'Escolha uma loja para começar a vender.'}
          {!data && !error && storeError && <p role="alert" className="mt-2 text-red-400">{storeError}</p>}
          <button disabled={busy || !online} className="mx-auto mt-3 block text-brand-400 disabled:opacity-50" onClick={async () => {
            setBusy(true)
            setError('')
            try {
              await useAuth.getState().refreshProfile()
              await refreshConfig()
            } catch (e) {
              setError((e as Error).message)
            } finally {
              setBusy(false)
            }
          }}>Atualizar lojas</button>
        </div>
      )}
    </div>
  )
}

function SalePanel({ config, refs }: { config: ConfigProfile; refs: Refs }) {
  const [busca, setBusca] = useState('')
  const [grupo, setGrupo] = useState<number | 'all'>('all')
  const [checkout, setCheckout] = useState(false)
  const [mobileCart, setMobileCart] = useState(false)
  const [printSale, setPrintSale] = useState<LocalSale | null>(null)
  const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem('pdv_add_sound') !== 'off')
  const [feedback, setFeedback] = useState<{ id: number; nome: string; quantidade: number; token: number } | null>(null)
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const feedbackToken = useRef(0)
  const audioContext = useRef<AudioContext | null>(null)

  useEffect(() => () => {
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current)
    void audioContext.current?.close()
  }, [])

  const catalog = useLiveQuery(() => db.products.toArray(), [])
  const selection = config
  const products = useMemo(() => (catalog ?? []).filter((p) =>
    selection?.catalog_item_ids
      ? selection.catalog_item_ids.includes(p.catalog_key ?? '')
      : p.tipo === 'servico' && p.valor_venda > 0,
  ), [catalog, selection])
  const catalogMeta = useLiveQuery(() => db.meta.get('catalog'), [])?.value as
    | { updatedAt?: string; source?: string }
    | undefined

  const itens = useCart((s) => s.itens)
  const desconto = useCart((s) => s.desconto)
  const add = useCart((s) => s.add)
  const { total, count } = cartTotals(itens, desconto)

  const toggleSound = () => {
    const next = !soundEnabled
    localStorage.setItem('pdv_add_sound', next ? 'on' : 'off')
    setSoundEnabled(next)
  }

  const playAddSound = () => {
    try {
      const context = audioContext.current ?? new AudioContext()
      audioContext.current = context
      if (context.state === 'suspended') void context.resume().catch(() => {})
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      const now = context.currentTime
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(740, now)
      oscillator.frequency.exponentialRampToValueAtTime(980, now + 0.13)
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.exponentialRampToValueAtTime(0.045, now + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(now)
      oscillator.stop(now + 0.17)
    } catch {
      return
    }
  }

  const handleAdd = (product: Product) => {
    add(product)
    const quantidade = useCart.getState().itens.find((item) => item.id === product.id)?.quantidade ?? 1
    feedbackToken.current += 1
    setFeedback({ id: product.id, nome: product.nome, quantidade, token: feedbackToken.current })
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current)
    feedbackTimer.current = setTimeout(() => setFeedback(null), 1800)
    if (soundEnabled) playAddSound()
  }

  const grupos = useMemo(() => {
    const map = new Map<number, string>()
    for (const p of products) {
      if (p.grupo_id != null && p.grupo_nome) map.set(p.grupo_id, p.grupo_nome)
    }
    return [...map.entries()].map(([id, nome]) => ({ id, nome })).sort((a, b) => a.nome.localeCompare(b.nome))
  }, [products])

  const filtered = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return products
      .filter((p) => (grupo === 'all' || p.grupo_id === grupo) &&
        (!q || p.nome.toLowerCase().includes(q) || (p.codigo ?? '').toLowerCase().includes(q)))
      .sort((a, b) => a.nome.localeCompare(b.nome))
  }, [products, grupo, busca])

  const confirmSale = async (pagamentos: SalePayment[]) => {
    const state = useCart.getState()
    const { subtotal, total: t } = cartTotals(state.itens, state.desconto)
    if (!config.loja_id) throw new Error('Loja não configurada')
    const sale: LocalSale = {
      uuid: crypto.randomUUID(),
      createdAt: Date.now(),
      itens: state.itens,
      pagamentos,
      desconto: state.desconto,
      subtotal,
      total: t,
      status: 'pending',
      tries: 0,
      vendedor: useAuth.getState().profile?.nome ?? null,
      loja_nome: config.nome,
      perfil_id: config.id,
      loja_id: config.loja_id,
      operador_uid: useAuth.getState().profile?.uid,
    }
    await db.sales.put(sale)
    state.clear()
    void processOutbox()
    return sale
  }

  const handlePrint = (sale: LocalSale) => {
    setPrintSale(sale)
    const clear = () => {
      setPrintSale(null)
      window.removeEventListener('afterprint', clear)
    }
    window.addEventListener('afterprint', clear)
    setTimeout(() => window.print(), 60)
  }

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col">
        <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {feedback && `${feedback.nome} adicionado. ${feedback.quantidade} no carrinho.`}
        </span>
        <div className="flex items-center gap-2 border-b border-slate-800 p-3">
          <div className="relative min-w-24 flex-1">
            <Search size={17} className="absolute top-1/2 left-3 -translate-y-1/2 text-slate-500" />
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar produto ou código…"
              className="w-full rounded-xl border border-slate-800 bg-slate-900 py-2.5 pr-3 pl-9 text-sm outline-none placeholder:text-slate-600 focus:border-brand-500"
            />
          </div>
          <div className="flex min-w-0 items-center gap-2 overflow-x-auto pb-0.5">
            <button
              onClick={() => setGrupo('all')}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                grupo === 'all' ? 'bg-brand-500 text-brand-ink' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              Todos
            </button>
            {grupos.map((g) => (
              <button
                key={g.id}
                onClick={() => setGrupo(g.id)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  grupo === g.id ? 'bg-brand-500 text-brand-ink' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {g.nome}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={toggleSound}
            aria-label={soundEnabled ? 'Desativar som ao adicionar' : 'Ativar som ao adicionar'}
            aria-pressed={soundEnabled}
            title={soundEnabled ? 'Som ligado' : 'Som desligado'}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
          >
            {soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {products.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-slate-500">
              <Package size={44} className="text-slate-700" />
              <div>
                <p className="font-medium text-slate-400">Nenhum item da loja no catálogo</p>
                <p className="mt-1 text-sm">
                  Sincronize e selecione os itens vendidos nesta loja em Configurações.
                </p>
              </div>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500">
              Nenhum produto encontrado para “{busca}”.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
              {filtered.map((p) => (
                <button
                  key={p.id}
                  onClick={() => handleAdd(p)}
                  className={`group relative flex flex-col overflow-hidden rounded-2xl border bg-slate-900 text-left transition-all active:scale-[0.98] ${feedback?.id === p.id ? 'border-brand-500 ring-2 ring-brand-500/35' : 'border-slate-800 hover:border-brand-500/60'}`}
                >
                  {feedback?.id === p.id && (
                    <span key={feedback.token} className="cart-added-badge absolute top-2 right-2 z-10 flex items-center gap-1 rounded-full bg-brand-500 px-2 py-1 text-[11px] font-bold text-brand-ink shadow-md">
                      <Check size={13} /> Adicionado
                    </span>
                  )}
                  {p.imagem ? (
                    <img src={p.imagem} alt="" className="h-20 w-full object-cover" loading="lazy" />
                  ) : (
                    <div className="flex h-14 items-center justify-center bg-slate-800/70 text-slate-600">
                      <Package size={22} />
                    </div>
                  )}
                  <div className="flex flex-1 flex-col p-2.5">
                    <div className="line-clamp-2 min-h-9 text-[13px] leading-tight font-medium">
                      {p.nome}
                    </div>
                    <div className="mt-auto flex items-end justify-between pt-1.5">
                      <span className="text-sm font-bold text-brand-400">{brl(p.valor_venda)}</span>
                      {p.estoque != null && (
                        <span className="text-[10px] text-slate-500">est. {p.estoque}</span>
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {catalogMeta?.updatedAt && (
          <div className="border-t border-slate-800/60 px-3 py-1 text-[11px] text-slate-600">
            Catálogo {catalogMeta.source === 'cache' ? '(cache) ' : ''}de{' '}
            {new Date(catalogMeta.updatedAt).toLocaleString('pt-BR')}
          </div>
        )}

        <div className="relative border-t border-slate-800 p-3 md:hidden">
          {feedback && (
            <div key={feedback.token} aria-hidden="true" className="cart-added-toast pointer-events-none absolute right-3 bottom-full left-3 mb-2 flex items-center gap-2 rounded-xl border border-brand-500/40 bg-slate-900 px-3 py-2.5 text-sm text-slate-100 shadow-lg">
              <Check size={18} className="shrink-0 text-brand-400" />
              <span className="min-w-0 flex-1 truncate font-semibold">{feedback.nome}</span>
              <span className="shrink-0 text-xs text-slate-400">{feedback.quantidade} no carrinho</span>
            </div>
          )}
          <button
            onClick={() => setMobileCart(true)}
            className="flex w-full items-center justify-between rounded-xl bg-brand-500 px-4 py-3 font-bold text-brand-ink"
          >
            <span className="flex items-center gap-2">
              <span key={feedback?.token ?? 0} className={feedback ? 'cart-added-bounce' : ''}>
                <ShoppingCart size={18} />
              </span>
              Carrinho · {count}
            </span>
            <span>{brl(total)}</span>
          </button>
        </div>
      </section>

      <aside className="hidden w-80 shrink-0 border-l border-slate-800 md:flex lg:w-96">
        <div className="flex-1">
          <CartPanel onCheckout={() => setCheckout(true)} />
        </div>
      </aside>

      {mobileCart && (
        <div className="fixed inset-0 z-40 bg-black/70 md:hidden" onClick={() => setMobileCart(false)}>
          <div
            className="absolute inset-x-0 bottom-0 max-h-[85dvh] rounded-t-2xl border-t border-slate-800 bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <CartPanel
              onCheckout={() => {
                setMobileCart(false)
                setCheckout(true)
              }}
            />
          </div>
        </div>
      )}

      {checkout && (
        <CheckoutModal
          config={config}
          refs={refs}
          total={total}
          onConfirm={confirmSale}
          onPrint={handlePrint}
          onClose={() => setCheckout(false)}
        />
      )}

      {printSale && <PrintTermo sale={printSale} termo={config?.termo_texto ?? DEFAULT_TERMO} />}
    </div>
  )
}
