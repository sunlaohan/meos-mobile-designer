import { createApp } from 'vue';
import MeriMobile from 'meri-mobile';
import Lazyload from 'meri-mobile/es/lazyload/index.mjs';
import Harness from './ComponentStylesHarness.vue';
import 'meri-mobile/lib/index.css';
import '../../src/styles.css';
import '../../src/theme.css';
createApp(Harness).use(MeriMobile).use(Lazyload, { lazyComponent: true }).mount('#app');
