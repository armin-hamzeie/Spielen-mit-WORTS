/** [german, article (nouns only), plural (null if none/uncountable or not a noun), Persian meaning, optional example] */
export type WordRow = [german: string, article: 'der' | 'die' | 'das' | null, plural: string | null, persian: string, example?: string];
/** [type, prompt, options (4), index of the correct option, Persian explanation] */
export type SeedQuestion = [type: 'VOCAB' | 'GRAMMAR', prompt: string, options: string[], correct: number, explanation: string];
