export const EXTRA_PERMISSION_OPTIONS = [
  {
    label: 'setting.perm.claw.channel',
    options: [
      { label: 'setting.perm.claw.channelList', value: 'claw/channel/list' },
      { label: 'setting.perm.claw.channelAdd', value: 'claw/channel/add' },
      { label: 'setting.perm.claw.channelEdit', value: 'claw/channel/edit' },
      {
        label: 'setting.perm.claw.channelDelete',
        value: 'claw/channel/delete',
      },
      {
        label: 'setting.perm.claw.channelToggle',
        value: 'claw/channel/toggleEnable',
      },
      {
        label: 'setting.perm.claw.channelTest',
        value: 'claw/channel/testSend',
      },
    ],
  },
  {
    label: 'setting.perm.claw.agent',
    options: [
      {
        label: 'setting.perm.claw.agentRoleList',
        value: 'claw/agent/roles/list',
      },
      {
        label: 'setting.perm.claw.agentRoleDetail',
        value: 'claw/agent/roles/detail',
      },
      { label: 'setting.perm.claw.agentList', value: 'claw/agent/list' },
      {
        label: 'setting.perm.claw.agentActiveList',
        value: 'claw/agent/activeList',
      },
      { label: 'setting.perm.claw.agentDetail', value: 'claw/agent/detail' },
      { label: 'setting.perm.claw.agentAdd', value: 'claw/agent/add' },
      {
        label: 'setting.perm.claw.agentSetActive',
        value: 'claw/agent/setActive',
      },
      { label: 'setting.perm.claw.agentRemove', value: 'claw/agent/remove' },
      {
        label: 'setting.perm.claw.agentUpdateBasic',
        value: 'claw/agent/updateBasic',
      },
      {
        label: 'setting.perm.claw.agentUpdateConfig',
        value: 'claw/agent/updateConfig',
      },
      { label: 'setting.perm.claw.agentStatus', value: 'claw/agent/status' },
      {
        label: 'setting.perm.claw.agentRoleConfig',
        value: 'claw/agent/roleConfig',
      },
    ],
  },
  {
    label: 'setting.perm.claw.workspaceHost',
    options: [
      {
        label: 'setting.perm.claw.workspaceHostList',
        value: 'claw/workspaceHost/list',
      },
      {
        label: 'setting.perm.claw.workspaceHostAdd',
        value: 'claw/workspaceHost/add',
      },
      {
        label: 'setting.perm.claw.workspaceHostEdit',
        value: 'claw/workspaceHost/edit',
      },
      {
        label: 'setting.perm.claw.workspaceHostDelete',
        value: 'claw/workspaceHost/delete',
      },
    ],
  },
  {
    label: 'setting.perm.claw.cron',
    options: [
      { label: 'setting.perm.claw.cronList', value: 'claw/cron/list' },
      { label: 'setting.perm.claw.cronStat', value: 'claw/cron/stat' },
      { label: 'setting.perm.claw.cronAdd', value: 'claw/cron/add' },
      { label: 'setting.perm.claw.cronUpdate', value: 'claw/cron/update' },
      { label: 'setting.perm.claw.cronDelete', value: 'claw/cron/delete' },
      { label: 'setting.perm.claw.cronToggle', value: 'claw/cron/toggle' },
      { label: 'setting.perm.claw.cronRun', value: 'claw/cron/run' },
      { label: 'setting.perm.claw.cronLogs', value: 'claw/cron/logs' },
      { label: 'setting.perm.claw.cronHistory', value: 'claw/cron/history' },
      {
        label: 'setting.perm.claw.cronHistoryDelete',
        value: 'claw/cron/history/delete',
      },
    ],
  },
  {
    label: 'setting.perm.claw.mcp',
    options: [
      { label: 'setting.perm.claw.mcpList', value: 'claw/mcp/list' },
      { label: 'setting.perm.claw.mcpDetail', value: 'claw/mcp/detail' },
      { label: 'setting.perm.claw.mcpAdd', value: 'claw/mcp/add' },
      { label: 'setting.perm.claw.mcpEdit', value: 'claw/mcp/edit' },
      { label: 'setting.perm.claw.mcpRemove', value: 'claw/mcp/remove' },
      { label: 'setting.perm.claw.mcpSetEnable', value: 'claw/mcp/setEnable' },
    ],
  },
  {
    label: 'setting.perm.claw.objective',
    options: [
      {
        label: 'setting.perm.claw.objectiveProjectList',
        value: 'claw/objective/project/list',
      },
      {
        label: 'setting.perm.claw.objectiveProjectAdd',
        value: 'claw/objective/project/add',
      },
      {
        label: 'setting.perm.claw.objectiveProjectEdit',
        value: 'claw/objective/project/edit',
      },
      {
        label: 'setting.perm.claw.objectiveProjectDelete',
        value: 'claw/objective/project/delete',
      },
      {
        label: 'setting.perm.claw.objectiveItemAdd',
        value: 'claw/objective/item/add',
      },
      {
        label: 'setting.perm.claw.objectiveItemEdit',
        value: 'claw/objective/item/edit',
      },
      {
        label: 'setting.perm.claw.objectiveItemDelete',
        value: 'claw/objective/item/delete',
      },
      {
        label: 'setting.perm.claw.objectiveItemToggle',
        value: 'claw/objective/item/toggle',
      },
      {
        label: 'setting.perm.claw.objectiveFocusList',
        value: 'claw/objective/focus/list',
      },
      {
        label: 'setting.perm.claw.objectiveFocusAdd',
        value: 'claw/objective/focus/add',
      },
      {
        label: 'setting.perm.claw.objectiveFocusEdit',
        value: 'claw/objective/focus/edit',
      },
      {
        label: 'setting.perm.claw.objectiveFocusDelete',
        value: 'claw/objective/focus/delete',
      },
      {
        label: 'setting.perm.claw.objectiveFocusStatus',
        value: 'claw/objective/focus/status',
      },
    ],
  },
  {
    label: 'setting.perm.claw.option',
    options: [
      { label: 'setting.perm.claw.optionGet', value: 'claw/option/get' },
      {
        label: 'setting.perm.claw.optionGetMulti',
        value: 'claw/option/getMulti',
      },
      { label: 'setting.perm.claw.optionSet', value: 'claw/option/set' },
      {
        label: 'setting.perm.claw.optionSetMulti',
        value: 'claw/option/setMulti',
      },
    ],
  },
  {
    label: 'setting.perm.claw.project',
    options: [
      { label: 'setting.perm.claw.projectList', value: 'claw/project/list' },
      {
        label: 'setting.perm.claw.projectDetail',
        value: 'claw/project/detail',
      },
      { label: 'setting.perm.claw.projectAdd', value: 'claw/project/add' },
      { label: 'setting.perm.claw.projectEdit', value: 'claw/project/edit' },
      {
        label: 'setting.perm.claw.projectDelete',
        value: 'claw/project/delete',
      },
      {
        label: 'setting.perm.claw.projectEventList',
        value: 'claw/project/event/list',
      },
      {
        label: 'setting.perm.claw.projectEventTypes',
        value: 'claw/project/event/types',
      },
      {
        label: 'setting.perm.claw.projectEventAdd',
        value: 'claw/project/event/add',
      },
      {
        label: 'setting.perm.claw.projectEventEdit',
        value: 'claw/project/event/edit',
      },
      {
        label: 'setting.perm.claw.projectEventDelete',
        value: 'claw/project/event/delete',
      },
    ],
  },
  {
    label: 'setting.perm.claw.metric',
    options: [
      { label: 'setting.perm.claw.metricList', value: 'claw/metric/list' },
      { label: 'setting.perm.claw.metricAdd', value: 'claw/metric/add' },
      { label: 'setting.perm.claw.metricEdit', value: 'claw/metric/edit' },
      { label: 'setting.perm.claw.metricDelete', value: 'claw/metric/delete' },
      {
        label: 'setting.perm.claw.metricItemList',
        value: 'claw/metric/item/list',
      },
      {
        label: 'setting.perm.claw.metricItemUpsert',
        value: 'claw/metric/item/upsert',
      },
      {
        label: 'setting.perm.claw.metricItemBatch',
        value: 'claw/metric/item/batch',
      },
      {
        label: 'setting.perm.claw.metricItemDelete',
        value: 'claw/metric/item/delete',
      },
      {
        label: 'setting.perm.claw.metricItemSummary',
        value: 'claw/metric/item/summary',
      },
    ],
  },
  {
    label: 'setting.perm.claw.note',
    options: [
      { label: 'setting.perm.claw.noteList', value: 'claw/note/list' },
      { label: 'setting.perm.claw.noteTypes', value: 'claw/note/types' },
      { label: 'setting.perm.claw.noteAdd', value: 'claw/note/add' },
      { label: 'setting.perm.claw.noteEdit', value: 'claw/note/edit' },
      { label: 'setting.perm.claw.noteDelete', value: 'claw/note/delete' },
    ],
  },
  {
    label: 'setting.perm.claw.backlog',
    options: [
      { label: 'setting.perm.claw.backlogList', value: 'claw/backlog/list' },
      { label: 'setting.perm.claw.backlogTypes', value: 'claw/backlog/types' },
      { label: 'setting.perm.claw.backlogAdd', value: 'claw/backlog/add' },
      { label: 'setting.perm.claw.backlogEdit', value: 'claw/backlog/edit' },
      {
        label: 'setting.perm.claw.backlogDelete',
        value: 'claw/backlog/delete',
      },
      {
        label: 'setting.perm.claw.backlogStatus',
        value: 'claw/backlog/status',
      },
    ],
  },
  {
    label: 'setting.perm.claw.wiki',
    options: [
      { label: 'setting.perm.claw.wikiList', value: 'claw/wiki/list' },
      { label: 'setting.perm.claw.wikiGet', value: 'claw/wiki/get' },
      { label: 'setting.perm.claw.wikiAdd', value: 'claw/wiki/add' },
      { label: 'setting.perm.claw.wikiEdit', value: 'claw/wiki/edit' },
      { label: 'setting.perm.claw.wikiDelete', value: 'claw/wiki/delete' },
      { label: 'setting.perm.claw.wikiChat', value: 'claw/wiki/chat' },
    ],
  },
  {
    label: 'setting.perm.claw.skills',
    options: [
      { label: 'setting.perm.claw.skillsList', value: 'claw/skills/list' },
      { label: 'setting.perm.claw.skillsDetail', value: 'claw/skills/detail' },
      { label: 'setting.perm.claw.skillsDelete', value: 'claw/skills/delete' },
    ],
  },
  {
    label: 'setting.perm.claw.task',
    options: [
      { label: 'setting.perm.claw.taskList', value: 'claw/task/list' },
      { label: 'setting.perm.claw.taskDetail', value: 'claw/task/detail' },
      { label: 'setting.perm.claw.taskDelete', value: 'claw/task/delete' },
      { label: 'setting.perm.claw.taskStop', value: 'claw/task/stop' },
      { label: 'setting.perm.claw.taskRetry', value: 'claw/task/retry' },
    ],
  },
  {
    label: 'setting.perm.claw.tools',
    options: [
      { label: 'setting.perm.claw.toolList', value: 'claw/tools/list' },
    ],
  },
]
