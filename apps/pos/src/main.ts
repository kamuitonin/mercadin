import { createApp } from 'vue';
import App from './App.vue';
import { applyColorMode, readStoredColorMode } from './composables/useStoreSettings';
import './index.css';

// Apply persisted color mode before mount to prevent theme flash
applyColorMode(readStoredColorMode());

createApp(App).mount('#root');
