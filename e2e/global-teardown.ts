import { rmSync } from 'node:fs'
import path from 'node:path'

export default async function globalTeardown() {
  rmSync(path.resolve(__dirname, '.tmp'), { recursive: true, force: true })
}
