import { readFileSync } from 'node:fs'

const env = Object.fromEntries(
  readFileSync(new URL('../.env', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l.trim() && !l.trim().startsWith('#') && l.includes('='))
    .map((l) => {
      const i = l.indexOf('=')
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()]
    }),
)

const headers = {
  'Content-Type': 'application/json',
  'access-token': env.GC_ACCESS_TOKEN ?? '',
  'secret-access-token': env.GC_SECRET_TOKEN ?? '',
}

const get = async (p) => (await fetch(`https://api.gestaoclick.com${p}`, { headers })).json()

// 1. busca de clientes — testa parâmetros comuns
for (const q of ['busca=geral', 'nome=geral', 'search=geral']) {
  const j = await get(`/clientes?${q}`)
  console.log(`\n=== /clientes?${q} → total=${j?.meta?.total_registros ?? '?'} first=${j?.data?.[0]?.nome ?? JSON.stringify(j).slice(0, 200)}`)
}

// 2. acha produto com fotos e com variações
for (let pagina = 1; pagina <= 6; pagina++) {
  const j = await get(`/produtos?pagina=${pagina}`)
  for (const p of j?.data ?? []) {
    if (p.fotos?.length) console.log(`\n=== fotos produto ${p.id} (${p.nome}):\n${JSON.stringify(p.fotos).slice(0, 500)}`)
    if (p.possui_variacao === '1' && p.variacoes?.length > 1) {
      console.log(`\n=== variacoes produto ${p.id} (${p.nome}):\n${JSON.stringify(p.variacoes).slice(0, 1400)}`)
    }
  }
}
console.log('\nprobe done')
