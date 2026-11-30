import { createApp } from 'vue';
import MeriMobile from 'meri-mobile';
import Lazyload from 'meri-mobile/es/lazyload/index.mjs';
import AccountApp from './AccountApp.vue';
import 'meri-mobile/lib/index.css';
import './styles.css';
import './account.css';
import './feedback.css';

export function mountProduct() {
  createApp(AccountApp).use(MeriMobile).use(Lazyload, { lazyComponent: true }).mount('#app');
}
