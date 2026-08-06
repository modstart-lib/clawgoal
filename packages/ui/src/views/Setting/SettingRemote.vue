<template>
  <div class="max-w-[800px] pt-2">
    <div
      class="flex flex-col gap-4 rounded-lg border border-gray-100 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 sm:flex-row sm:items-center sm:justify-between"
    >
      <div class="flex min-w-0 items-center gap-3">
        <div class="relative shrink-0">
          <img
            v-if="user.avatar"
            :src="user.avatar"
            class="h-10 w-10 rounded-full object-cover"
            alt="avatar"
          />
          <div
            v-else
            class="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10"
          >
            <UserIcon class="h-5 w-5 text-primary" aria-hidden="true" />
          </div>
          <img
            v-if="user.vipIcon"
            :src="user.vipIcon"
            class="absolute -right-1.5 -top-1.5 h-5 w-5 object-cover"
            alt="vip"
            aria-hidden="true"
          />
        </div>
        <div class="min-w-0 flex-1">
          <div class="truncate font-medium text-gray-900 dark:text-gray-100">
            {{
              user.isLoggedIn
                ? user.username || $t('setting.remoteUnknownUser')
                : $t('setting.remoteNotLoggedIn')
            }}
          </div>
          <div class="mt-0.5 text-xs text-gray-400">
            {{
              user.isLoggedIn
                ? user.isVip
                  ? $t('setting.remoteVipUser')
                  : $t('setting.remoteNormalUser')
                : $t('setting.remoteNotLoggedInDesc')
            }}
          </div>
        </div>
      </div>

      <div class="flex shrink-0 items-center justify-end gap-2">
        <div v-if="builtinInfo" class="text-right">
          <div class="text-xs text-gray-400">
            {{ $t('setting.remoteBuiltinQuota') }}
          </div>
          <div class="font-semibold text-primary">
            {{ builtinInfo.quota.toLocaleString() }}
          </div>
        </div>
        <a-button v-if="user.isLoggedIn" danger @click="handleLogout">
          <div class="inline-flex items-center gap-1">
            <LogOutIcon class="h-4 w-4" aria-hidden="true" />
            {{ $t('setting.remoteLogout') }}
          </div>
        </a-button>
        <a-button v-else type="primary" @click="handleLogin">
          <div class="inline-flex items-center gap-1">
            <LogInIcon class="h-4 w-4" aria-hidden="true" />
            {{ $t('setting.remoteLogin') }}
          </div>
        </a-button>
      </div>
    </div>
  </div>

  <UserLoginModal v-model:open="loginVisible" />
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { Modal } from 'ant-design-vue'
import { useI18n } from 'vue-i18n'
import { useUserRemote } from '@/composables/userRemote.ts'
import UserLoginModal from '@/components/UserLoginModal.vue'
import { testActionSet, testActionUnset } from '@/utils/test'
import LogInIcon from '~icons/lucide/log-in'
import LogOutIcon from '~icons/lucide/log-out'
import UserIcon from '~icons/lucide/user'

const { t } = useI18n()
const user = useUserRemote()
const builtinInfo = user.builtinInfo
const loginVisible = ref(false)

function handleLogin() {
  loginVisible.value = true
}

function handleLogout() {
  Modal.confirm({
    title: t('setting.remoteLogoutConfirmTitle'),
    content: t('setting.remoteLogoutConfirmContent'),
    okText: t('setting.remoteLogout'),
    cancelText: t('common.cancel'),
    okButtonProps: { danger: true },
    onOk: () => {
      user.clearUserData()
    },
  })
}

onMounted(() => {
  testActionSet('setting.remote.login', handleLogin)
})

onUnmounted(() => {
  testActionUnset('setting.remote.login')
})
</script>
