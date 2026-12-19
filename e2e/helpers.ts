import { readFileSync } from 'node:fs'
import path from 'node:path'

export interface E2eFixture {
  photos: {
    kyotoId: string
    sydneyId: string
    tokyoId: string
    undatedId: string
    privDlId: string
    privLockedId: string
  }
  albums: {
    japanSlug: string
    harbourSlug: string
    draftId: string
    draftSlug: string
    familyId: string
    familyLinkToken: string
    clientId: string
    clientPassword: string
  }
  adminPassword: string
}

export function loadFixture(): E2eFixture {
  const filePath = path.resolve(__dirname, '.tmp/fixture.json')
  return JSON.parse(readFileSync(filePath, 'utf8')) as E2eFixture
}
