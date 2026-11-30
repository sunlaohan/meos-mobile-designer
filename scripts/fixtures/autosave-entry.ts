// Development-only fixture: no account client, tokens or real cloud requests.
import { createApp } from 'vue';
import MeriMobile from 'meri-mobile';
import Lazyload from 'meri-mobile/es/lazyload/index.mjs';
import Harness from './AutosaveHarness.vue';
import 'meri-mobile/lib/index.css';
import '../../src/theme.css';
import '../../src/styles.css';
import '../../src/account.css';
import '../../src/feedback.css';
document.documentElement.dataset.theme = 'dark';
document.documentElement.dataset.surface = 'product';
createApp(Harness).use(MeriMobile).use(Lazyload, { lazyComponent: true }).mount('#fixture');
