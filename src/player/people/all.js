// Every person's look at once, for the worker that cuts their figures
// (player/cut-worker.js): a worker is built as one file. The page itself
// fetches each only when chosen (index.js).
import { look as tam } from './tam.js'
import { look as nia } from './nia.js'
import { look as kai } from './kai.js'
import { look as spidermiles } from './spidermiles.js'
import { look as peter } from './peter.js'

export const looks = {rook:{}, tam, nia, kai, spidermiles, peter}
