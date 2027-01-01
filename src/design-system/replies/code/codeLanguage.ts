export function codeLanguage(code: string, declared?: string) {
  if (declared && declared !== 'text') return declared
  const start = code.trimStart()
  if (/^(select\b|with\s+\w+\s+as\s*\(|create\s+(?:table|index)\b|explain\s+select\b)/i.test(start))
    return 'sql'
  if (/^(?:export )?(?:interface \w+|type \w+\s*=|(?:const|let) \w+\s*:)/.test(start)) return 'typescript'
  if (/^(?:pub )?(?:async )?fn \w+\(|^use \w+::/.test(start)) return 'rust'
  if (/^package \w+\s*\n|^func \w+\(/.test(start)) return 'go'
  if (/^(?:export )?(?:const |let |var |function |async function |import .* from ['"])/.test(start))
    return 'javascript'
  if (/^(?:def \w+\(|from \S+ import |import (?:pandas|numpy|os|sys)\b)/.test(start)) return 'python'
  if (/^(?:#!.*\b(?:ba)?sh\b|curl |\$ |npm |git )/.test(start)) return 'bash'
  if (/^\{\s*"[^"]+"\s*:/.test(start)) return 'json'
  return 'text'
}
