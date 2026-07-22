import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
} from '../../../../../backend/src/workflow/type.js'
import type { FunctionCallSchedule } from '../../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import { tempPath } from '../../../lib/media.js'
import { config } from '../../../../../backend/src/config/index.js'
import { promises as fs } from 'fs'

/**
 * ImageToImage — 通过 /api/mock/imageToImage 接口将图片风格转换
 * 输入: Image (图片文件路径), Prompt (string)
 * 输出: Image (jpg 路径)
 */
export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam
  ): Promise<NodeRunResult> {
    const image = param.runInputs['Image'] as string | undefined
    const prompt = param.runInputs['Prompt'] as string | undefined
    if (!image) {
      return {
        status: 'error',
        statusMsg: 'Missing input: Image',
        runOutputs: {},
      }
    }
    if (!prompt) {
      return {
        status: 'error',
        statusMsg: 'Missing input: Prompt',
        runOutputs: {},
      }
    }
    const output = tempPath('jpg')
    try {
      const imgBuf = await fs.readFile(image)
      const formData = new FormData()
      formData.append(
        'image',
        new Blob([imgBuf], { type: 'image/jpeg' }),
        'input.jpg'
      )
      formData.append('prompt', prompt)
      const res = await fetch(
        `http://127.0.0.1:${config.port}/api/mock/imageToImage`,
        {
          method: 'POST',
          body: formData,
        }
      )
      if (!res.ok) {
        const msg = await res.text()
        return {
          status: 'error',
          statusMsg: `mock/imageToImage failed: ${msg}`,
          runOutputs: {},
        }
      }
      const buf = Buffer.from(await res.arrayBuffer())
      await fs.writeFile(output, buf)
      return { status: 'success', statusMsg: '', runOutputs: { Image: output } }
    } catch (e: any) {
      return {
        status: 'error',
        statusMsg: e.message || String(e),
        runOutputs: {},
      }
    }
  },
} satisfies FunctionCallSchedule
