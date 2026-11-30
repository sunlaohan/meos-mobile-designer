import { createApp, h } from 'vue';
import ActivationAdmin from '../../src/components/ActivationAdmin.vue';
import GlobalNotifications from '../../src/components/GlobalNotifications.vue';
import { initializeLanguage } from '../../src/utils/i18n';
import { initializeTheme } from '../../src/utils/useTheme';
import '../../src/styles.css';
import '../../src/account.css';
import '../../src/theme.css';
import '../../src/feedback.css';
declare const __COMPOSE_ADMIN_TEST__: boolean;
if (typeof __COMPOSE_ADMIN_TEST__ === 'undefined' || !__COMPOSE_ADMIN_TEST__) {
  document.body.textContent = '此入口仅供隔离测试服务使用，未连接账号服务。';
} else {
  initializeLanguage('product'); initializeTheme('product');
  createApp({ render: () => h('div', { style: 'height:100%;display:flex;flex-direction:column' }, [h('div', { style: 'flex:none;padding:8px 20px;background:#514320;color:#ffe7ab;font-size:12px;text-align:center' }, '隔离自测 · 仅使用虚构数据，不连接线上账号'), h(GlobalNotifications), h(ActivationAdmin)]) }).mount('#app');
}
