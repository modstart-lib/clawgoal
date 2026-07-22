export const START = '__start__'
export const END = '__end__'

const APPEND_ARRAY_FIELDS = new Set([
  'intentHistories',
  'nodeHistories',
  'conversationHistory',
])

type NodeRunner<TState extends Record<string, any>> = (
  state: TState
) => Promise<Partial<TState>> | Partial<TState>

type RouteResolver<TState extends Record<string, any>> = (
  state: TState
) => string | undefined

export class NativeStateGraph<TState extends Record<string, any>> {
  private nodes = new Map<string, NodeRunner<TState>>()
  private edges = new Map<string, string[]>()
  private conditionalEdges = new Map<string, RouteResolver<TState>>()

  addNode(name: string, runner: NodeRunner<TState>): this {
    this.nodes.set(name, runner)
    return this
  }

  addEdge(from: string, to: string): this {
    const existing = this.edges.get(from) ?? []
    existing.push(to)
    this.edges.set(from, existing)
    return this
  }

  addConditionalEdges(from: string, resolver: RouteResolver<TState>): this {
    this.conditionalEdges.set(from, resolver)
    return this
  }

  compile(): NativeCompiledGraph<TState> {
    return new NativeCompiledGraph(
      new Map(this.nodes),
      new Map(this.edges),
      new Map(this.conditionalEdges)
    )
  }
}

export class NativeCompiledGraph<TState extends Record<string, any>> {
  constructor(
    private readonly nodes: Map<string, NodeRunner<TState>>,
    private readonly edges: Map<string, string[]>,
    private readonly conditionalEdges: Map<string, RouteResolver<TState>>
  ) {}

  async *stream(
    initialState: TState,
    _config?: Record<string, unknown>
  ): AsyncGenerator<Record<string, Partial<TState>>> {
    let state: TState = { ...initialState }
    let current = this.nextFrom(START, state)
    let guard = 0
    const maxSteps = 100

    while (current && current !== END) {
      if (++guard > maxSteps) {
        throw new Error(`Native graph exceeded max steps (${maxSteps})`)
      }

      const runner = this.nodes.get(current)
      if (!runner) throw new Error(`Native graph node not found: ${current}`)

      const update = (await runner(state)) ?? {}
      state = this.mergeState(state, update)
      yield { [current]: update }

      current = this.nextFrom(current, state)
    }
  }

  private nextFrom(from: string, state: TState): string | undefined {
    const conditional = this.conditionalEdges.get(from)
    if (conditional) return conditional(state)
    const next = this.edges.get(from) ?? []
    return next[0]
  }

  private mergeState(state: TState, update: Partial<TState>): TState {
    const next = { ...state, ...update } as TState

    for (const field of APPEND_ARRAY_FIELDS) {
      const updateValue = update[field as keyof TState]
      if (!Array.isArray(updateValue)) continue

      const stateValue = state[field as keyof TState]
      next[field as keyof TState] = [
        ...(Array.isArray(stateValue) ? stateValue : []),
        ...updateValue,
      ] as TState[keyof TState]
    }

    return next
  }
}

export function createNativeGraph<TState extends Record<string, any>>() {
  return new NativeStateGraph<TState>()
}
