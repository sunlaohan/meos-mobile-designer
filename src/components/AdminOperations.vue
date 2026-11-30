<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Activity, AlertCircle, ArrowDownToLine, ArrowLeft, ArrowRight, CheckCircle2, Database, FileText, RefreshCw, Search, Users, Wand2 } from 'lucide-vue-next';
import AsyncButton from './AsyncButton.vue';
import EditorSelect from './EditorSelect.vue';
import TextButton from './TextButton.vue';
import { accountError, adminApi, AdminRequestError } from '../utils/accountClient';
import { adminCsv, type AdminOverview, type AdminUser, type AdminPage, type AdminJob, type AdminList } from '../utils/adminOperations';
import { useI18n, formatDate } from '../utils/i18n';
const props = defineProps<{ section: 'overview' | 'users' | 'pages' | 'jobs' | 'system' }>();
const emit = defineEmits<{ (event: 'expired'): void }>();
const { t } = useI18n();
const loading = ref(false), error = ref(''), days = ref(30), search = ref(''), appliedSearch = ref(''), status = ref('all'), page = ref(1);
const overview = ref<AdminOverview | null>(null), users = ref<AdminUser[]>([]), pages = ref<AdminPage[]>([]), jobs = ref<AdminJob[]>([]), total = ref(0);
let revision = 0;
const titles = { overview: '运营概览', users: '用户管理', pages: '页面记录', jobs: 'AI 任务', system: '服务状态' };
const isList = computed(() => ['users', 'pages', 'jobs'].includes(props.section));
const periodOptions = computed(() => [7, 30, 90].map(value => ({ value, label: t(`近 ${value} 天`) })));
const statusOptions = computed(() => {
  const options = props.section === 'users'
    ? [['all', '全部状态'], ['verified', '已验证邮箱'], ['pending', '待验证邮箱']]
    : props.section === 'pages'
      ? [['all', '全部状态'], ['active', '正常'], ['deleted', '已删除']]
      : [['all', '全部状态'], ['queued', '排队中'], ['running', '生成中'], ['completed', '已完成'], ['failed', '失败'], ['cancelled', '已取消']];
  return options.map(([value, label]) => ({ value, label: t(label) }));
});
const time = (value: string | null) => value ? formatDate(value, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '—';
const jobName = (value: string) => t(({ queued: '排队中', running: '生成中', completed: '已完成', failed: '失败', cancelled: '已取消' } as Record<string, string>)[value] || value);
const failureName = (value: string | null) => value ? t(({ timeout: '生成超时', launch: '任务启动失败', validation: '模型响应校验失败', upstream: '模型或网络服务异常', unknown: '生成失败' } as Record<string, string>)[value] || '生成失败') : '—';
const inputName = (value: string) => t(value === 'image' ? '图片生成' : value === 'requirements' ? '需求生成' : '未记录方式');
const successRate = computed(() => { const w = overview.value?.window; return w && w.completed + w.failed ? `${(100 * w.completed / (w.completed + w.failed)).toFixed(1)}%` : '—'; });
const trendMax = computed(() => Math.max(1, ...(overview.value?.trend || []).map(item => item.jobs)));
const cards = computed(() => {
  const o = overview.value; if (!o) return [];
  return [
    { label: '注册用户', value: o.totals.users, note: t('已验证邮箱 {0}', [o.totals.verified]), icon: Users },
    { label: '云端页面', value: o.totals.pages, note: t('已删除 {0}', [o.totals.deletedPages]), icon: FileText },
    { label: '创作用户', value: o.window.activeCreators, note: t('所选周期内保存或生成过页面'), icon: Activity },
    { label: 'AI 生成次数', value: o.window.jobs, note: t('当前排队 / 生成中 {0}', [o.window.activeJobs]), icon: Wand2 },
    { label: '新增用户', value: o.window.newUsers, note: t('所选周期内注册'), icon: Users },
    { label: '新增页面', value: o.window.newPages, note: t('含周期内创建后删除的页面'), icon: FileText },
    { label: '生成成功率', value: successRate.value, note: t('成功 {0} / 失败 {1}', [o.window.completed, o.window.failed]), icon: CheckCircle2 },
    { label: '平均生成耗时', value: o.window.averageSeconds === null ? '—' : `${o.window.averageSeconds}s`, note: t('仅有完整计时的成功任务'), icon: Activity },
  ];
});
async function refresh() {
  const turn = ++revision;
  loading.value = true; error.value = '';
  try {
    const query = new URLSearchParams({ section: props.section === 'system' ? 'overview' : props.section, days: String(days.value), page: String(page.value), status: status.value, search: appliedSearch.value });
    const data = await adminApi<AdminOverview | AdminList<AdminUser | AdminPage | AdminJob>>(`operations?${query}`);
    if (turn !== revision) return;
    if ('totals' in data) overview.value = data;
    else {
      total.value = data.total;
      if (props.section === 'users') users.value = data.items as AdminUser[];
      if (props.section === 'pages') pages.value = data.items as AdminPage[];
      if (props.section === 'jobs') jobs.value = data.items as AdminJob[];
    }
  } catch (failure) {
    if (turn !== revision) return;
    error.value = accountError(failure);
    if (failure instanceof AdminRequestError && failure.status === 401) emit('expired');
  } finally { if (turn === revision) loading.value = false; }
}
function filter() { appliedSearch.value = search.value.trim(); page.value = 1; void refresh(); }
function changePeriod(value: string | number) { days.value = Number(value); page.value = 1; void refresh(); }
function changeStatus(value: string | number) { status.value = String(value); filter(); }
function nextPage(step: number) { page.value += step; void refresh(); }
function download() {
  let rows: unknown[][] = [];
  if (props.section === 'users') rows = [[t('用户编号'), t('邮箱'), t('状态'), t('页面数'), t('注册时间'), t('最近登录'), t('最近保存')], ...users.value.map(u => [u.id, u.email, t(u.email_confirmed_at ? '已验证邮箱' : '待验证邮箱'), u.pages, time(u.created_at), time(u.last_sign_in_at), time(u.last_design_at)])];
  if (props.section === 'pages') rows = [[t('页面编号'), t('页面名称'), t('邮箱'), t('状态'), t('创建时间'), t('更新时间')], ...pages.value.map(p => [p.id, p.title, p.email, t(p.deleted_at ? '已删除' : '正常'), time(p.created_at), time(p.updated_at)])];
  if (props.section === 'jobs') rows = [[t('任务编号'), t('邮箱'), t('状态'), t('模型'), t('生成方式'), t('耗时（秒）'), t('创建时间'), t('失败分类')], ...jobs.value.map(j => [j.id, j.email, jobName(j.status), j.model, inputName(j.input_mode), j.seconds, time(j.created_at), failureName(j.failure_category)])];
  const url = URL.createObjectURL(new Blob([adminCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = `compose-${props.section}-${page.value}.csv`; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
watch(() => props.section, () => { search.value = ''; appliedSearch.value = ''; status.value = 'all'; page.value = 1; overview.value = null; total.value = 0; users.value = []; pages.value = []; jobs.value = []; void refresh(); }, { immediate: true });
onBeforeUnmount(() => { revision++; });
</script>

<template>
  <section class="admin-operations" :aria-busy="loading">
    <div class="dashboard-heading"><div><div class="eyebrow">PLATFORM OPERATIONS</div><h1>{{ t(titles[section]) }}</h1><p class="muted">{{ section === 'overview' ? t('了解平台使用情况，关注创作与生成质量。') : section === 'users' ? t('查询注册、验证和创作情况，不读取用户设计内容。') : section === 'pages' ? t('仅展示页面元数据，不开放他人设计稿。') : section === 'jobs' ? t('查看线上异步任务摘要，按任务编号定位异常。') : t('检查当前服务环境与配置就绪情况。') }}</p></div><div class="operations-actions"><EditorSelect v-if="section === 'overview' || section === 'jobs'" class="admin-period-select" :model-value="days" :options="periodOptions" :disabled="loading" :aria-label="t('统计周期')" @update:model-value="changePeriod" /><AsyncButton class="account-secondary" :disabled="loading" :loading="loading" @click="refresh"><RefreshCw :size="15" />{{ t('刷新') }}</AsyncButton></div></div>
    <div v-if="error" class="operations-error" role="alert"><AlertCircle :size="22" /><div><strong>{{ t('数据暂不可用') }}</strong><p>{{ t(error) }}</p><TextButton tone="muted" @click="refresh">{{ t('重新连接') }}</TextButton></div></div>
    <div v-else-if="loading" class="operations-loading" role="status"><span class="inline-action-spinner" />{{ t('正在读取运营数据…') }}</div>
    <template v-else-if="section === 'overview' && overview">
      <div class="operations-metrics"><article v-for="card in cards" :key="card.label"><div><span>{{ t(card.label) }}</span><component :is="card.icon" :size="18" /></div><strong>{{ card.value }}</strong><small>{{ card.note }}</small></article></div>
      <div class="operations-grid"><article class="operations-panel"><header><h2>{{ t('AI 生成趋势') }}</h2><span>{{ t('北京时间 · 按天统计') }}</span></header><div class="operations-chart" :aria-label="t('每日 AI 生成次数')"><div v-for="item in overview.trend" :key="item.day" class="operations-chart-day" :title="`${item.day} · ${item.jobs}`"><span>{{ item.jobs || '' }}</span><i :style="{ height: `${Math.max(2, item.jobs / trendMax * 120)}px` }" /><small>{{ item.day.slice(5) }}</small></div></div><p class="muted">{{ t('取消 {0} 次；成功率仅按成功与失败任务计算。', [overview.window.cancelled]) }}</p></article>
      <article class="operations-panel"><header><h2>{{ t('需要关注') }}</h2></header><div class="operations-fact"><span>{{ t('生成失败') }}</span><strong :class="{ danger: overview.window.failed > 0 }">{{ overview.window.failed }}</strong></div><div class="operations-fact"><span>{{ t('待验证邮箱') }}</span><strong>{{ overview.totals.users - overview.totals.verified }}</strong></div><div class="operations-fact"><span>{{ t('可用激活码') }}</span><strong>{{ overview.totals.unusedCodes }}</strong></div><p class="muted">{{ t('可在 AI 任务中筛选失败记录，在用户管理中查询邮箱验证状态。') }}</p></article></div>
      <article class="operations-panel"><header><h2>{{ t('模型使用情况') }}</h2><span>{{ t('所选周期') }}</span></header><div v-if="!overview.models.length" class="operations-empty">{{ t('暂无已采集的生成任务') }}</div><div v-for="model in overview.models" :key="model.model" class="operations-model"><code>{{ model.model === 'unknown' ? t('未记录模型') : model.model }}</code><span>{{ t('生成 {0} · 成功 {1} · 失败 {2}', [model.jobs, model.completed, model.failed]) }}</span></div></article>
      <p class="operations-footnote">{{ t('数据更新于 {0}', [time(overview.asOf)]) }}<br />{{ t('AI 摘要从 {0} 开始持续采集，保留 90 天；此前仅能补录尚未清理的任务。', [time(overview.collectingSince)]) }}<br />{{ t('创作用户按最近保存或 AI 生成记录去重，不等同于访问活跃用户；不统计浏览量、在线人数或模型费用。') }}</p>
    </template>
    <template v-else-if="section === 'system' && overview">
      <div class="operations-grid"><article class="operations-panel"><header><h2>{{ t('服务就绪检查') }}</h2><Database :size="20" /></header><div class="operations-fact"><span>{{ t('当前环境') }}</span><strong>{{ overview.service.runtime === 'netlify' ? 'Netlify' : t('本地开发') }}</strong></div><div class="operations-fact"><span>{{ t('数据库连接') }}</span><strong>{{ t('可连接') }}</strong></div><div class="operations-fact"><span>{{ t('管理员认证') }}</span><strong>{{ t(overview.service.adminConfigured ? '已配置' : '未配置') }}</strong></div><div class="operations-fact"><span>{{ t('AI 服务密钥') }}</span><strong :class="{ danger: !overview.service.aiConfigured }">{{ t(overview.service.aiConfigured ? '已配置' : '未配置') }}</strong></div><div class="operations-fact"><span>{{ t('生成模式') }}</span><strong>{{ t(overview.service.asyncGeneration ? '云端异步任务' : '本地同步生成') }}</strong></div><p class="muted">{{ t('配置就绪不代表上游服务实时可用。此检查不调用付费模型，也不展示任何密钥。') }}</p></article><article class="operations-panel"><header><h2>{{ t('数据与隐私') }}</h2></header><p>{{ t('运营后台不读取用户设计正文、提示词或上传附件。') }}</p><p>{{ t('任务摘要保留 90 天，任务正文继续按原策略短期清理。') }}</p><p>{{ t('用户与页面查询为只读，激活码删除不影响已注册账号。') }}</p><p>{{ t('CSV 仅导出当前筛选结果的当前页，包含账号邮箱，请妥善保管。') }}</p><p class="muted">{{ t('数据来源是当前部署配置的数据库；本地与线上是否共用数据取决于环境配置。') }}</p></article></div>
    </template>
    <template v-else-if="isList">
      <form class="list-controls" @submit.prevent="filter"><div class="account-search"><Search :size="17" /><input v-model="search" maxlength="100" :placeholder="t(section === 'users' ? '搜索邮箱或用户编号' : section === 'pages' ? '搜索页面名称、邮箱或编号' : '搜索邮箱、模型或任务编号')" :aria-label="t('搜索运营记录')" /></div><EditorSelect class="admin-status-select" :model-value="status" :options="statusOptions" :aria-label="t('状态筛选')" :disabled="loading" @update:model-value="changeStatus" /><button class="account-primary" :disabled="loading" type="submit">{{ t('查询') }}</button><button class="account-secondary" :disabled="loading || !total" type="button" @click="download"><ArrowDownToLine :size="15" />{{ t('导出当前页') }}</button></form>
      <div class="code-table-wrap"><table class="code-table operations-table"><thead><tr v-if="section === 'users'"><th>{{ t('用户') }}</th><th>{{ t('邮箱状态') }}</th><th>{{ t('页面数') }}</th><th>{{ t('注册时间') }}</th><th>{{ t('最近登录') }}</th><th>{{ t('最近保存') }}</th></tr><tr v-else-if="section === 'pages'"><th>{{ t('页面') }}</th><th>{{ t('所属用户') }}</th><th>{{ t('状态') }}</th><th>{{ t('创建时间') }}</th><th>{{ t('更新时间') }}</th></tr><tr v-else><th>{{ t('任务') }}</th><th>{{ t('用户') }}</th><th>{{ t('状态') }}</th><th>{{ t('模型 / 方式') }}</th><th>{{ t('耗时') }}</th><th>{{ t('失败分类') }}</th></tr></thead><tbody>
        <template v-if="section === 'users'"><tr v-for="user in users" :key="user.id"><td>{{ user.email }}<small>{{ user.id }}</small></td><td><span class="status-pill" :class="user.email_confirmed_at ? 'completed' : 'queued'">{{ t(user.email_confirmed_at ? '已验证邮箱' : '待验证邮箱') }}</span></td><td>{{ user.pages }}</td><td>{{ time(user.created_at) }}</td><td>{{ time(user.last_sign_in_at) }}</td><td>{{ time(user.last_design_at) }}</td></tr></template>
        <template v-else-if="section === 'pages'"><tr v-for="item in pages" :key="item.id"><td>{{ item.title }}<small>{{ item.id }}</small></td><td>{{ item.email }}</td><td><span class="status-pill" :class="item.deleted_at ? 'cancelled' : 'completed'">{{ t(item.deleted_at ? '已删除' : '正常') }}</span></td><td>{{ time(item.created_at) }}</td><td>{{ time(item.updated_at) }}</td></tr></template>
        <template v-else><tr v-for="job in jobs" :key="job.id"><td><code>{{ job.id }}</code><small>{{ time(job.created_at) }}</small></td><td>{{ job.email }}</td><td><span class="status-pill" :class="job.status">{{ jobName(job.status) }}</span><small v-if="job.stale" class="danger">{{ t('超过 10 分钟，待超时清理') }}</small></td><td>{{ job.model || t('未记录模型') }}<small>{{ inputName(job.input_mode) }}</small></td><td>{{ job.seconds === null ? '—' : `${job.seconds}s` }}</td><td>{{ failureName(job.failure_category) }}</td></tr></template>
        <tr v-if="!total"><td colspan="6" class="empty-table">{{ t('没有符合条件的记录') }}</td></tr>
      </tbody></table></div>
      <div class="operations-pagination"><span>{{ t('共 {0} 条 · 第 {1} 页', [total, page]) }}</span><button class="account-secondary" :disabled="loading || page <= 1" @click="nextPage(-1)"><ArrowLeft :size="15" />{{ t('上一页') }}</button><button class="account-secondary" :disabled="loading || page * 25 >= total" @click="nextPage(1)">{{ t('下一页') }}<ArrowRight :size="15" /></button></div><p class="operations-footnote">{{ section === 'jobs' ? t('仅包含已采集的线上异步任务，不包含本地同步生成。历史任务不重建，未知耗时显示为 —。') : t('仅展示账号和页面元数据，不允许从这里打开、修改或删除他人的设计。') }}</p>
    </template>
  </section>
</template>
