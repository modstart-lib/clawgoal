import apiClient from './client'
import { createSharedRequest } from '@/utils/shareRequest'

export const getAccountCurrent = createSharedRequest(
  async (): Promise<{
    authType: string
    username: string
    isSupervisor: boolean
    isCreator: boolean
  }> => {
    const response = await apiClient.post('/account/current')
    return response.data.data
  }
)
