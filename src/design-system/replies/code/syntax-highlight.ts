import type { HighlighterCore } from 'shiki/core'

const grammars = {
  javascript: () => import('shiki/langs/javascript.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  bash: () => import('shiki/langs/bash.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  csv: () => import('shiki/langs/csv.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
}
const aliases: Record<string, string> = {
  js: 'javascript',
  ts: 'typescript',
  py: 'python',
  sh: 'bash',
  shell: 'bash',
  md: 'markdown',
  rs: 'rust',
  yml: 'yaml',
  svg: 'xml',
  txt: 'text',
  log: 'text',
}
const languageNames: Record<string, string> = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  json: 'JSON',
  python: 'Python',
  bash: 'Bash',
  text: 'Plain text',
  html: 'HTML',
  css: 'CSS',
  csv: 'CSV',
  go: 'Go',
  java: 'Java',
  jsx: 'JSX',
  markdown: 'Markdown',
  rust: 'Rust',
  sql: 'SQL',
  tsx: 'TSX',
  xml: 'XML',
  yaml: 'YAML',
}
export function languageName(language: string) {
  const key = Object.hasOwn(aliases, language) ? aliases[language] : language
  return Object.hasOwn(languageNames, key) ? languageNames[key] : language
}
export type CodeToken = { content: string; role?: string }
const colors: Record<string, string> = {
  '#df847c': 'comment',
  '#81bc69': 'string',
  '#899bdc': 'constant',
  '#cfa1de': 'entity',
  '#9a9b9e': 'punctuation',
  '#00a7aa': 'keyword',
  '#98e342': 'entity',
  '#fc4384': 'operator',
  '#f39b35': 'constant',
  '#a06fca': 'number',
  '#e6db74': 'string',
  '#696d70': 'comment',
}
let highlighter: Promise<HighlighterCore> | undefined
const loading = new Map<string, Promise<void>>()
export async function highlightCode(
  code: string,
  language: string,
  theme: 'slackbot' | 'snippet' = 'slackbot',
): Promise<CodeToken[][]> {
  const key = language.toLowerCase()
  const lang = Object.hasOwn(aliases, key) ? aliases[key] : key
  const loader = Object.hasOwn(grammars, lang) && grammars[lang as keyof typeof grammars]
  if (!loader || code.length > 100000) return code.split(/\r\n|\r|\n/).map((content) => [{ content }])
  highlighter ??= Promise.all([import('shiki/core'), import('shiki/engine/javascript')]).then(
    ([core, engine]) =>
      core.createHighlighterCore({
        engine: engine.createJavaScriptRegexEngine(),
        langs: [],
        themes: [
          {
            name: 'space-slackbot',
            settings: [
              { settings: { foreground: '#f8f8f8', background: '#212428' } },
              { scope: ['comment', 'punctuation.definition.comment'], settings: { foreground: '#df847c' } },
              {
                scope: ['string', 'string.regexp', 'constant.other.symbol'],
                settings: { foreground: '#81bc69' },
              },
              { scope: ['constant'], settings: { foreground: '#899bdc' } },
              { scope: ['entity.name'], settings: { foreground: '#cfa1de' } },
              { scope: ['punctuation', 'constant.character.escape'], settings: { foreground: '#9a9b9e' } },
            ],
          },
          {
            name: 'space-snippet',
            settings: [
              { settings: { foreground: '#d1d2d3', background: '#1a1d21' } },
              { scope: ['keyword', 'storage'], settings: { foreground: '#00a7aa' } },
              { scope: ['keyword.operator'], settings: { foreground: '#fc4384' } },
              { scope: ['constant'], settings: { foreground: '#f39b35' } },
              { scope: ['constant.numeric'], settings: { foreground: '#a06fca' } },
              {
                scope: ['entity.name', 'variable.other.constant', 'markup.heading'],
                settings: { foreground: '#98e342' },
              },
              {
                scope: ['string', 'punctuation.definition.string', 'markup.inline.raw'],
                settings: { foreground: '#e6db74' },
              },
              { scope: ['comment', 'punctuation.definition.comment'], settings: { foreground: '#696d70' } },
            ],
          },
        ],
      }),
  )
  const engine = await highlighter
  if (!loading.has(lang))
    loading.set(
      lang,
      loader().then(async (grammar) => {
        await engine.loadLanguage(grammar.default)
        const loaded = engine.getLanguage(lang)
        const tokenize = loaded.tokenizeLine2.bind(loaded)
        loaded.tokenizeLine2 = (...args) => {
          const result = tokenize(...args)
          // A partial grammar state can incorrectly color every following line.
          if (result.stoppedEarly) throw new Error('syntax_highlight_timeout')
          return result
        }
      }),
    )
  await loading.get(lang)
  return engine
    .codeToTokens(code, { lang, theme: theme === 'snippet' ? 'space-snippet' : 'space-slackbot' })
    .tokens.map((line) =>
      line.map((token) => ({
        content: token.content,
        role: colors[token.color?.toLowerCase() ?? ''],
      })),
    )
}
