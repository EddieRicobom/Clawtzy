type Expression = (time: number) => number

const degrees = Math.PI / 180
const functions: Record<string, { arity: number; run: (...args: number[]) => number }> = {
  'math.sin': { arity: 1, run: (x) => Math.sin(x * degrees) },
  'math.cos': { arity: 1, run: (x) => Math.cos(x * degrees) },
  'math.abs': { arity: 1, run: Math.abs },
  'math.sqrt': { arity: 1, run: Math.sqrt },
  'math.exp': { arity: 1, run: Math.exp },
  'math.pow': { arity: 2, run: Math.pow },
  'math.mod': { arity: 2, run: (x, y) => x % y },
  'math.clamp': { arity: 3, run: (x, min, max) => Math.max(min, Math.min(max, x)) },
}

const token = /\s*(?:(\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[a-z_][a-z0-9_.]*|[+*/(),-])/giy

/** Compile the arithmetic and time expressions used by idle clips without executing scripts. */
export function compileCobblemonExpression(source: string): Expression | undefined {
  const input = source.trim()
  if (!input || input.length > 512) return
  const tokens: string[] = []
  token.lastIndex = 0
  while (token.lastIndex < input.length) {
    const match = token.exec(input)
    if (!match) return
    tokens.push(match[0].trim().toLowerCase())
  }
  let cursor = 0
  function expect(wanted: string) {
    if (tokens[cursor++] !== wanted) throw new Error('Invalid MoLang expression')
  }
  function term(): Expression {
    const value = tokens[cursor++]
    if (value === '+' || value === '-') {
      const operand = term()
      return value === '-' ? (time) => -operand(time) : operand
    }
    if (value === '(') {
      const grouped = expression()
      expect(')')
      return grouped
    }
    if (value === 'q.anim_time' || value === 'query.anim_time') return (time) => time
    const number = Number(value)
    if (Number.isFinite(number)) return () => number
    if (!Object.prototype.hasOwnProperty.call(functions, value)) throw new Error('Unsupported MoLang expression')
    const { arity, run } = functions[value]
    expect('(')
    const args = Array.from({ length: arity }, (_, index) => {
      if (index) expect(',')
      return expression()
    })
    expect(')')
    if (arity === 1) return (time) => run(args[0](time))
    if (arity === 2) return (time) => run(args[0](time), args[1](time))
    return (time) => run(args[0](time), args[1](time), args[2](time))
  }
  function product(): Expression {
    let result = term()
    while (tokens[cursor] === '*' || tokens[cursor] === '/') {
      const operator = tokens[cursor++]
      const left = result
      const right = term()
      result = operator === '*' ? (time) => left(time) * right(time) : (time) => left(time) / right(time)
    }
    return result
  }
  function expression(): Expression {
    let result = product()
    while (tokens[cursor] === '+' || tokens[cursor] === '-') {
      const operator = tokens[cursor++]
      const left = result
      const right = product()
      result = operator === '+' ? (time) => left(time) + right(time) : (time) => left(time) - right(time)
    }
    return result
  }
  try {
    const result = expression()
    if (cursor === tokens.length) return result
  } catch {
    return undefined
  }
}
