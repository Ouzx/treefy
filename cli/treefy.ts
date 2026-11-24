import { readFileSync } from 'node:fs'
import { diff, parse } from '../src'

const [command, ...args] = process.argv.slice(2)
const read = (path: string) => parse(readFileSync(path, 'utf8'))

if (command === 'diff' && args.length === 2) process.stdout.write(diff(read(args[0]!), read(args[1]!)))
else {
  console.error('usage: treefy diff <before> <after>')
  process.exit(2)
}
