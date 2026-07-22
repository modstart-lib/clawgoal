import { ref } from 'vue'

/**
 * Options for `useAutoGenerate`
 *
 * @typeParam TSource - The type of the source/content field (the "required" field that triggers auto-gen)
 * @typeParam TTitle - The type of the title field (the auto-generated field)
 * @typeParam THours - The type of the estimated hours field (optional auto-generated field)
 */
export interface UseAutoGenerateOptions<
  TSource = string,
  TTitle = string,
  THours = number | null,
> {
  /** Getter for the source/description/content field (required, on top) */
  sourceField: () => TSource
  /** Getter for the title field (auto-generated, below) */
  titleField: () => TTitle
  /** Setter for the title field */
  setTitle: (v: TTitle) => void
  /** Async function to generate a title from the source */
  generateTitle: (source: TSource) => Promise<TTitle>

  /** Getter for the estimated hours field (optional) */
  hoursField?: () => THours
  /** Setter for the estimated hours field */
  setHours?: (v: number) => void
  /** Async function to generate estimated hours from title + source */
  generateHours?: (title: TTitle, source: TSource) => Promise<number>
}

/**
 * Composable that encapsulates the auto-generation pattern:
 *
 * 1. **Focus-triggered**: When the title input is focused, if title is empty and
 *    source is non-empty, auto-generates the title from the source.
 *
 * 2. **Serial submit generation**: Before submit, if title is empty → generates
 *    title first; if estimated hours is empty → generates hours after title.
 *
 * Returns reactive states `generatingTitle` / `calculatingHours` so the component
 * can bind dynamic placeholders, button text, etc.
 */
export function useAutoGenerate<
  TSource = string,
  TTitle = string,
  THours = number | null,
>(options: UseAutoGenerateOptions<TSource, TTitle, THours>) {
  const generatingTitle = ref(false)
  const calculatingHours = ref(false)

  /** Handle title input focus — auto-generate title from source if empty */
  async function handleTitleFocus() {
    if (generatingTitle.value) return
    const title = options.titleField()
    if (title != null && String(title).trim()) return
    const src = options.sourceField()
    if (!src || !String(src).trim()) return
    generatingTitle.value = true
    try {
      const result = await options.generateTitle(src)
      if (result != null) {
        const currentTitle = options.titleField()
        const isEmpty = currentTitle == null || !String(currentTitle).trim()
        if (isEmpty) options.setTitle(result)
      }
    } catch {
      // silent — user can type manually
    } finally {
      generatingTitle.value = false
    }
  }

  /**
   * Call before submit to serial-generate title then estimated hours.
   * Returns `true` if generation was attempted/completed, `false` if nothing was needed.
   */
  async function generateBeforeSubmit() {
    // Step 1: generate title if empty
    const titleVal = options.titleField()
    const titleEmpty = titleVal == null || !String(titleVal).trim()
    const srcVal = options.sourceField()
    const srcHasContent = srcVal != null && String(srcVal).trim().length > 0

    if (titleEmpty && srcHasContent && !generatingTitle.value) {
      generatingTitle.value = true
      try {
        const result = await options.generateTitle(srcVal)
        if (result != null) {
          const current = options.titleField()
          if (current == null || !String(current).trim()) {
            options.setTitle(result)
          }
        }
      } catch {
        // silent — user can still submit after
      } finally {
        generatingTitle.value = false
      }
    }

    // Step 2: generate estimated hours if empty
    if (
      options.generateHours &&
      options.hoursField &&
      options.setHours &&
      srcHasContent
    ) {
      const hoursVal = options.hoursField()
      const hoursEmpty = hoursVal == null || Number(hoursVal) <= 0
      if (hoursEmpty) {
        calculatingHours.value = true
        try {
          const hours = await options.generateHours(
            options.titleField(),
            srcVal
          )
          if (hours > 0) options.setHours(hours)
        } catch {
          // silent — user can fill later
        } finally {
          calculatingHours.value = false
        }
      }
    }
  }

  /**
   * Force-regenerate title from source, overwriting existing value.
   * Useful for the AI icon button click handler.
   */
  async function regenerateTitle() {
    const src = options.sourceField()
    if (!src || !String(src).trim()) return
    if (generatingTitle.value) return
    generatingTitle.value = true
    try {
      const result = await options.generateTitle(src)
      if (result != null) options.setTitle(result)
    } catch {
      // silent
    } finally {
      generatingTitle.value = false
    }
  }

  /**
   * Force-regenerate estimated hours from title + source, overwriting existing value.
   * Useful for the AI icon button click handler.
   */
  async function regenerateHours() {
    if (!options.generateHours || !options.setHours) return
    const src = options.sourceField()
    if (!src || !String(src).trim()) return
    if (calculatingHours.value) return
    calculatingHours.value = true
    try {
      const hours = await options.generateHours(options.titleField(), src)
      if (hours > 0) options.setHours(hours)
    } catch {
      // silent
    } finally {
      calculatingHours.value = false
    }
  }

  return {
    /** Reactive — true while title is being generated */
    generatingTitle,
    /** Reactive — true while estimated hours are being calculated */
    calculatingHours,
    /** Call on title input @focus */
    handleTitleFocus,
    /** Call before submit to serial-generate title → hours */
    generateBeforeSubmit,
    /** Force-regenerate title (overwrite existing) — for AI icon click */
    regenerateTitle,
    /** Force-regenerate estimated hours (overwrite existing) — for AI icon click */
    regenerateHours,
  }
}
