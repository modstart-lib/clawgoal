import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
} from '../../../../../backend/src/workflow/type.js'
import type { FunctionCallSchedule } from '../../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import { tempPath } from '../../../lib/media.js'
import { config } from '../../../../../backend/src/config/index.js'
import { promises as fs } from 'fs'
import { getUserAgent } from '../../../../../backend/src/utils/utils.js'

/**
 * TextToImage — 通过 AI API 将文字描述生成图片
 *
 * 支持供应商:
 *   - openai: OpenAI DALL-E (https://api.openai.com/v1/images/generations)
 *   - stablediffusion: Stable Diffusion WebUI (http://localhost:7860/sdapi/v1/txt2img)
 *   - custom: 自定义 API（兼容 OpenAI 格式）
 *
 * 当未配置 baseUrl 和 apiKey 时，自动回退到本地 mock API (/api/mock/textToImage)。
 *
 * 输入: Prompt (string)
 * 输出: Image (文件路径), ImageUrl (远程 URL)
 * 配置: provider, baseUrl, apiKey, model, negativePrompt, n, width, height
 */
export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam
  ): Promise<NodeRunResult> {
    const prompt = param.runInputs['Prompt'] as string | undefined
    if (!prompt) {
      return {
        status: 'error',
        statusMsg: 'Missing input: Prompt',
        runOutputs: {},
      }
    }

    const data = param.node.properties.data || {}
    const provider = String(data.provider || '')
    const baseUrl = String(data.baseUrl || '')
    const apiKey = String(data.apiKey || '')

    // Fallback to local mock API when no AI provider is configured
    if (!provider && !baseUrl && !apiKey) {
      return runMockApi(prompt, data)
    }

    return runAiApi(prompt, provider, baseUrl, apiKey, data)
  },
} satisfies FunctionCallSchedule

async function runMockApi(
  prompt: string,
  data: Record<string, any>
): Promise<NodeRunResult> {
  const width = Number(data.width || 512)
  const height = Number(data.height || 512)
  const output = tempPath('jpg')
  try {
    const res = await fetch(
      `http://127.0.0.1:${config.port}/api/mock/textToImage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, width, height }),
      }
    )
    if (!res.ok) {
      const msg = await res.text()
      return {
        status: 'error',
        statusMsg: `mock/textToImage failed: ${msg}`,
        runOutputs: {},
      }
    }
    const buf = Buffer.from(await res.arrayBuffer())
    await fs.writeFile(output, buf)
    return {
      status: 'success',
      statusMsg: '',
      runOutputs: { Image: output, ImageUrl: '' },
    }
  } catch (e: any) {
    return {
      status: 'error',
      statusMsg: e.message || String(e),
      runOutputs: {},
    }
  }
}

async function runAiApi(
  prompt: string,
  provider: string,
  baseUrl: string,
  apiKey: string,
  data: Record<string, any>
): Promise<NodeRunResult> {
  const model = String(data.model || '')
  const negativePrompt = String(data.negativePrompt || '')
  const n = Number(data.n || 1)
  const width = Number(data.width || 1024)
  const height = Number(data.height || 1024)

  // Determine endpoint URL
  let url = baseUrl
  if (!url) {
    if (provider === 'openai') {
      url = 'https://api.openai.com/v1/images/generations'
    } else if (provider === 'stablediffusion') {
      url = 'http://localhost:7860/sdapi/v1/txt2img'
    } else {
      return {
        status: 'error',
        statusMsg: 'API base URL is required',
        runOutputs: {},
      }
    }
  }

  try {
    if (provider === 'stablediffusion') {
      // Stable Diffusion WebUI API
      const body = {
        prompt,
        negative_prompt: negativePrompt || undefined,
        width,
        height,
        steps: 20,
        batch_size: Math.min(n, 4),
      }
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'User-Agent': getUserAgent(),
      }
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const msg = await res.text()
        return {
          status: 'error',
          statusMsg: `Stable Diffusion API failed (${res.status}): ${msg}`,
          runOutputs: {},
        }
      }
      const json = (await res.json()) as { images?: string[] }
      if (!json.images || json.images.length === 0) {
        return {
          status: 'error',
          statusMsg: 'No image generated',
          runOutputs: {},
        }
      }
      // Save first image from base64
      const output = tempPath('png')
      const buf = Buffer.from(json.images[0], 'base64')
      await fs.writeFile(output, buf)
      return {
        status: 'success',
        statusMsg: '',
        runOutputs: { Image: output, ImageUrl: '' },
      }
    } else {
      // OpenAI-compatible API (includes openai, custom)
      const body: Record<string, any> = {
        prompt,
        n: Math.min(n, 4),
        size: `${width}x${height}`,
      }
      if (model) body.model = model

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'User-Agent': getUserAgent(),
      }
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const msg = await res.text()
        return {
          status: 'error',
          statusMsg: `Image generation API failed (${res.status}): ${msg}`,
          runOutputs: {},
        }
      }
      const json = (await res.json()) as {
        data?: Array<{ url?: string; b64_json?: string }>
      }
      if (!json.data || json.data.length === 0) {
        return {
          status: 'error',
          statusMsg: 'No image generated',
          runOutputs: {},
        }
      }

      const item = json.data[0]
      const imageUrl = item.url || ''
      let imagePath = ''

      if (item.b64_json) {
        // Base64 response
        const output = tempPath('png')
        const buf = Buffer.from(item.b64_json, 'base64')
        await fs.writeFile(output, buf)
        imagePath = output
      } else if (imageUrl) {
        // URL response: download the image
        const imgRes = await fetch(imageUrl, {
          headers: { 'User-Agent': getUserAgent() },
        })
        if (!imgRes.ok) {
          return {
            status: 'error',
            statusMsg: `Failed to download generated image: ${imgRes.status}`,
            runOutputs: { ImageUrl: imageUrl },
          }
        }
        const ext = imageUrl.match(/\.(\w+)(?:\?|$)/)?.[1] || 'png'
        const output = tempPath(ext)
        const buf = Buffer.from(await imgRes.arrayBuffer())
        await fs.writeFile(output, buf)
        imagePath = output
      }

      return {
        status: 'success',
        statusMsg: '',
        runOutputs: { Image: imagePath, ImageUrl: imageUrl },
      }
    }
  } catch (e: any) {
    return {
      status: 'error',
      statusMsg: e.message || String(e),
      runOutputs: {},
    }
  }
}
