import { afterAll } from 'bun:test'
import { clean } from './fixture'

// Preloaded (bunfig.toml), so it runs once after every test file
afterAll(clean)
