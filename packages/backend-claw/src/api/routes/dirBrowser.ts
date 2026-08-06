import { Router } from 'express'
import type { AuthRequest } from '../../../../backend/src/api/middlewares/auth.js'
import { ResponseCodes } from '../../../../backend/src/api/types/constants.js'
import { apiHandler } from '../../../../backend/src/utils/api.js'
import { error, success } from '../../../../backend/src/utils/response.js'
import { useI18n } from '../../locale/index.js'
import { resolveWorkspaceHostControllerById } from '../../workspaceHost/controller.js'

const router: Router = Router()

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

function parseWorkspaceHostId(value: unknown): number {
  const id = Number(value ?? -1)
  return Number.isFinite(id) ? id : -1
}

async function resolveController(req: unknown, workspaceHostId: number) {
  const tenantId = (req as AuthRequest).user.tenantId
  const userId = (req as AuthRequest).user.userId
  return resolveWorkspaceHostControllerById(tenantId, userId, workspaceHostId)
}

function parseGitStatus(output: string, numstatOutput: string) {
  const statMap = new Map<string, { additions: number; deletions: number }>()
  for (const line of numstatOutput.split('\n')) {
    const [additions, deletions, filePath] = line.split('\t')
    if (!filePath) continue
    statMap.set(filePath, {
      additions: Number(additions) || 0,
      deletions: Number(deletions) || 0,
    })
  }

  let branch = ''
  const files: Array<{
    path: string
    status: string
    additions: number
    deletions: number
  }> = []
  for (const rawLine of output.split('\n')) {
    if (!rawLine.trim()) continue
    if (rawLine.startsWith('## ')) {
      branch = rawLine.slice(3).split('...')[0]?.trim() ?? ''
      continue
    }
    const status = rawLine.slice(0, 2).trim() || rawLine.slice(0, 2)
    const rawPath = rawLine.slice(3).trim()
    const filePath = rawPath.includes(' -> ')
      ? (rawPath.split(' -> ').pop() ?? rawPath)
      : rawPath
    const stat = statMap.get(filePath) ?? { additions: 0, deletions: 0 }
    files.push({
      path: filePath,
      status,
      additions: stat.additions,
      deletions: stat.deletions,
    })
  }
  return { branch, files }
}

/**
 * @Api /api/claw/dirBrowser/list
 * @Summary List workspace directory
 * @BodyParam workspaceHostId number Workspace host ID
 * @BodyParam path string Directory path
 * @ReturnDataExample {"path":"/repo","entries":[{"name":"src","path":"/repo/src","type":"directory","size":0}]}
 */
router.post(
  '/claw/dirBrowser/list',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { path } = req.body ?? {}
    if (!path)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('paramRequired'))
    const workspaceHostId = parseWorkspaceHostId(req.body?.workspaceHostId)
    const resolved = await resolveController(req, workspaceHostId)
    if (resolved.error) {
      return error(res, ResponseCodes.DEFAULT_ERROR, resolved.error)
    }
    const result = await resolved.controller.listDir(String(path), {
      limit: 500,
    })
    return success(res, {
      path: result.path,
      entries: result.entries ?? [],
      truncated: result.truncated ?? false,
      error: result.error,
    })
  })
)

/**
 * @Api /api/claw/dirBrowser/read
 * @Summary Read workspace file
 * @BodyParam workspaceHostId number Workspace host ID
 * @BodyParam path string File path
 * @BodyParam maxLimits? number Max content chars
 * @ReturnDataExample {"content":"hello"}
 */
router.post(
  '/claw/dirBrowser/read',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { path, maxLimits = 20000 } = req.body ?? {}
    if (!path)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('paramRequired'))
    const workspaceHostId = parseWorkspaceHostId(req.body?.workspaceHostId)
    const resolved = await resolveController(req, workspaceHostId)
    if (resolved.error) {
      return error(res, ResponseCodes.DEFAULT_ERROR, resolved.error)
    }
    const result = await resolved.controller.readFile(String(path), {
      maxLimits: Math.min(Number(maxLimits) || 20000, 100000),
    })
    return success(res, {
      content: result.content ?? '',
      error: result.error,
    })
  })
)

/**
 * @Api /api/claw/dirBrowser/git
 * @Summary Get workspace git status
 * @BodyParam workspaceHostId number Workspace host ID
 * @BodyParam path string Repository path
 * @ReturnDataExample {"branch":"main","files":[{"path":"src/index.ts","status":"M","additions":1,"deletions":0}]}
 */
router.post(
  '/claw/dirBrowser/git',
  apiHandler(async (req, res) => {
    const { t } = useI18n(req)
    const { path } = req.body ?? {}
    if (!path)
      return error(res, ResponseCodes.DEFAULT_ERROR, t('paramRequired'))
    const workspaceHostId = parseWorkspaceHostId(req.body?.workspaceHostId)
    const resolved = await resolveController(req, workspaceHostId)
    if (resolved.error) {
      return error(res, ResponseCodes.DEFAULT_ERROR, resolved.error)
    }
    const cwd = String(path)
    const gitDir = await resolved.controller.executeShell(
      `git -C ${shellQuote(cwd)} rev-parse --show-toplevel`,
      cwd,
      15000
    )
    if (gitDir.exitCode !== 0) {
      return success(res, {
        branch: '',
        files: [],
        error: gitDir.output || gitDir.error || 'not a git repository',
      })
    }
    const root = (gitDir.output ?? cwd).trim() || cwd
    const statusResult = await resolved.controller.executeShell(
      `git -C ${shellQuote(root)} status --porcelain=v1 -b`,
      root,
      15000
    )
    const numstatResult = await resolved.controller.executeShell(
      `git -C ${shellQuote(root)} diff --numstat && git -C ${shellQuote(root)} diff --cached --numstat`,
      root,
      15000
    )
    const parsed = parseGitStatus(
      statusResult.output ?? '',
      numstatResult.output ?? ''
    )
    return success(res, {
      root,
      branch: parsed.branch,
      files: parsed.files,
      error: statusResult.exitCode === 0 ? '' : statusResult.output,
    })
  })
)

export default router
