/** [german, article (nouns only), plural (null if none/uncountable or not a noun), Persian meaning, optional example] */
export type WordRow = [german: string, article: 'der' | 'die' | 'das' | null, plural: string | null, persian: string, example?: string];
