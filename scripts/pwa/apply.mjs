// Transforma os apps publicados em PWA (instaláveis na tela inicial).
// Roda no fim do build (scripts/build-vercel.mjs) sobre a pasta dist/ já montada.
// Para cada app: manifest próprio, ícones, service worker com escopo próprio, página offline,
// meta tags do iOS e o convite "Instalar app".
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = (p) => fileURLToPath(new URL(p, import.meta.url))
const BLACK = '#0B0B0C'

export const APPS = [
  {
    dir: 'app',
    name: 'Tesourinha Beauty',
    short_name: 'Tesourinha',
    description: 'Agende serviços de beleza, encontre profissionais e faça cursos gratuitos da Associação Tesourinha.',
    id: '/app/',
  },
  {
    dir: 'profissional',
    name: 'Tesourinha Pro',
    short_name: 'Tesourinha Pro',
    description: 'Agenda, clientes e serviços do profissional Tesourinha Beauty.',
    id: '/profissional/',
  },
  {
    dir: 'admin',
    name: 'Tesourinha Admin',
    short_name: 'Tesourinha Admin',
    description: 'Painel administrativo do Tesourinha Beauty.',
    id: '/admin/',
  },
]

const ICONS = ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png']

// Arquivos do build que o service worker baixa já na instalação (telas abrem offline).
// Das fontes de ícones, só a Ionicons é usada pelos apps; as outras (~3 MB) ficam de fora.
function buildFiles(root, scope) {
  const files = []
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = `${dir}/${e.name}`
      if (e.isDirectory()) walk(full)
      else files.push(relative(root, full).split('\\').join('/'))
    }
  }
  walk(root)
  return files
    .filter((f) => !['sw.js', 'index.html', 'offline.html', 'manifest.webmanifest'].includes(f) && !f.startsWith('icons/'))
    .filter((f) => /\.(?:js|css|png|jpe?g|svg|webp|ico|woff2?)$/.test(f) || /Ionicons[^/]*\.ttf$/.test(f))
    .filter((f) => !f.endsWith('.map'))
    .map((f) => scope + f)
}

function manifest(app, scope) {
  return {
    id: app.id,
    name: app.name,
    short_name: app.short_name,
    description: app.description,
    lang: 'pt-BR',
    dir: 'ltr',
    start_url: scope,
    scope,
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    orientation: app.dir === 'admin' ? 'any' : 'portrait',
    background_color: BLACK,
    theme_color: BLACK,
    categories: ['beauty', 'lifestyle', 'business'],
    icons: [
      { src: `${scope}icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `${scope}icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: `${scope}icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: `${scope}icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}

function headTags(app, scope) {
  return [
    `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />`,
    `<meta name="description" content="${app.description}" />`,
    `<meta name="theme-color" content="${BLACK}" />`,
    `<link rel="manifest" href="${scope}manifest.webmanifest" />`,
    `<link rel="apple-touch-icon" href="${scope}icons/apple-touch-icon.png" />`,
    `<meta name="mobile-web-app-capable" content="yes" />`,
    `<meta name="apple-mobile-web-app-capable" content="yes" />`,
    `<meta name="apple-mobile-web-app-title" content="${app.short_name}" />`,
    `<meta name="apple-mobile-web-app-status-bar-style" content="black" />`,
    `<meta name="format-detection" content="telephone=no" />`,
    `<style id="pwa-base">html{background:${BLACK};-webkit-text-size-adjust:100%;text-size-adjust:100%}body{overscroll-behavior-y:none;-webkit-tap-highlight-color:transparent}</style>`,
    `<script>window.__TESOURINHA_PWA__=${JSON.stringify({ scope, name: app.short_name })}</script>`,
    `<script src="${scope}pwa.js" defer></script>`,
  ].join('\n    ')
}

export function applyPwa(out, version = Date.now().toString(36)) {
  for (const app of APPS) {
    const root = `${out}/${app.dir}`
    const scope = `/${app.dir}/`

    mkdirSync(`${root}/icons`, { recursive: true })
    for (const icon of ICONS) copyFileSync(here(`icons/${icon}`), `${root}/icons/${icon}`)

    writeFileSync(`${root}/manifest.webmanifest`, JSON.stringify(manifest(app, scope), null, 2))

    writeFileSync(`${root}/pwa.js`, readFileSync(here('pwa.js'), 'utf8'))

    const sw = readFileSync(here('sw.js'), 'utf8')
      .replace('__VERSION__', version)
      .replace('__SCOPE__', scope)
      .replace('__ICONS__', JSON.stringify(ICONS.map((i) => `${scope}icons/${i}`)))
      .replace('__FILES__', JSON.stringify(buildFiles(root, scope)))
    writeFileSync(`${root}/sw.js`, sw)

    writeFileSync(
      `${root}/offline.html`,
      readFileSync(here('offline.html'), 'utf8').replaceAll('__NAME__', app.name).replaceAll('__SCOPE__', scope),
    )

    // index.html: idioma, viewport com safe areas do iOS e as tags do PWA
    let html = readFileSync(`${root}/index.html`, 'utf8')
    html = html
      .replace(/\s*<!-- pwa:start -->[\s\S]*?<!-- pwa:end -->/, '') // idempotente: pode rodar de novo
      .replace(/<html lang="[^"]*"/, '<html lang="pt-BR"')
      .replace(/<meta\s+name="viewport"[^>]*>\s*/i, '')
      .replace(/<meta\s+name="theme-color"[^>]*>\s*/i, '')
      .replace(/<meta\s+name="description"[^>]*>\s*/i, '')
      .replace(/<meta\s+httpEquiv=[^>]*>\s*/i, '')
      .replace('</head>', `    <!-- pwa:start -->\n    ${headTags(app, scope)}\n    <!-- pwa:end -->\n  </head>`)
    writeFileSync(`${root}/index.html`, html)
    console.log(`PWA pronto em ${scope}`)
  }
}

// Uso direto: node scripts/pwa/apply.mjs [pasta-dist]
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  applyPwa(process.argv[2] ?? fileURLToPath(new URL('../../dist', import.meta.url)))
}
