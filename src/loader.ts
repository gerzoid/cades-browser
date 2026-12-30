import { CadesError, describeError } from './errors.js';
import type { CadesPlugin } from './types.js';

const DEFAULT_TIMEOUT_MS = 15000;

/** Что известно о загрузке шима и расширения — нужно диагностике. */
export interface LoaderState {
    /** Шим подключила библиотека (иначе он уже был на странице). */
    shimLoadedByUs: boolean;
    /** true/false — вызывало ли расширение cadesplugin.set(); null — неизвестно. */
    pluginObjectSet: boolean | null;
}

export interface LoaderOptions {
    shimUrl?: string;
    loadTimeoutMs?: number;
    extraHints?: ReadonlyArray<readonly [number, string]>;
}

const w = (): any => globalThis as any;

/**
 * Загружает cadesplugin_api.js и дожидается ответа плагина.
 *
 * Сам объект плагина не возвращается из async-функций: в Chromium-браузерах window.cadesplugin —
 * это промис с навешанными методами, и async-функция «развернула» бы его в undefined.
 * Поэтому после ready() объект берётся через plugin().
 */
export class PluginLoader {
    readonly state: LoaderState = { shimLoadedByUs: false, pluginObjectSet: null };
    readonly shimUrl: string;
    readonly timeoutMs: number;

    private apiLoading: Promise<void> | null = null;
    // Сообщение шима о том, что сайта нет в списке доверенных узлов. Штатно шим показывает alert,
    // который блокирует страницу, поэтому он перехватывается и превращается в обычную ошибку.
    private untrustedSiteMessage: string | null = null;
    private readonly extraHints: ReadonlyArray<readonly [number, string]>;

    constructor(options: LoaderOptions = {}) {
        this.shimUrl = options.shimUrl ?? new URL('../vendor/cadesplugin_api.js', import.meta.url).href;
        this.timeoutMs = options.loadTimeoutMs ?? DEFAULT_TIMEOUT_MS;
        this.extraHints = options.extraHints ?? [];
    }

    describe(e: unknown): string {
        return describeError(e, this.extraHints);
    }

    /** Объект плагина. Вызывать только после ready(). */
    plugin(): CadesPlugin {
        return w().cadesplugin as CadesPlugin;
    }

    /** Дожидается плагина; бросает CadesError с понятной причиной, если расширение или плагин не установлены. */
    async ready(): Promise<void> {
        await this.loadApi();

        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(
                'Плагин не ответил за ' + Math.round((this.timeoutMs + 1000) / 1000) + ' с. '
                + 'Проверьте, что расширение КриптоПро в браузере включено (в Chrome это «Extension for CAdES Browser Plug-in»), '
                + 'а страница открыта по https (по http плагин работает только на localhost).')),
            this.timeoutMs + 1000);
        });

        try {
            await Promise.race([w().cadesplugin, timeout]);
        } catch (e) {
            if (this.untrustedSiteMessage) {
                throw new CadesError('UNTRUSTED_SITE', this.untrustedSiteMessage, { cause: e });
            }

            throw new CadesError('PLUGIN_UNAVAILABLE', expandLoadError(this.describe(e)), { cause: e });
        } finally {
            clearTimeout(timer);
        }

        if (this.untrustedSiteMessage) {
            throw new CadesError('UNTRUSTED_SITE', this.untrustedSiteMessage);
        }

        const plugin = w().cadesplugin;

        if (!plugin) {
            throw new CadesError('PLUGIN_UNAVAILABLE',
                'Объект cadesplugin исчез со страницы после загрузки. Обновите страницу (F5) и повторите.');
        }

        if (typeof plugin.CreateObjectAsync !== 'function') {
            throw new CadesError('PLUGIN_UNAVAILABLE',
                'Шим плагина решил, что этот браузер не поддерживает расширение (нет CreateObjectAsync). '
                + 'Браузер: ' + navigator.userAgent);
        }

        if (this.state.pluginObjectSet === false) {
            throw new CadesError('PLUGIN_UNAVAILABLE',
                'Расширение сообщило о загрузке, но не передало шиму объект плагина (cadesplugin.set не вызывался). '
                + 'Так бывает, когда в браузере установлено несколько расширений КриптоПро или расширение и плагин разных поколений. '
                + this.extensionSummary());
        }
    }

    /** Откуда взят шим и какой он версии. */
    shimSummary(): string {
        const plugin = w().cadesplugin;
        if (!plugin) {
            return 'объект cadesplugin отсутствует; ожидался по адресу ' + this.shimUrl;
        }

        return 'cadesplugin_api.js ' + (plugin.JSModuleVersion ?? 'без версии')
            + (this.state.shimLoadedByUs
                ? ', подключён библиотекой с ' + this.shimUrl
                : ', уже был на странице до библиотеки');
    }

    /** Что известно о расширении: какие его скрипты подключены и есть ли его объект на странице. */
    extensionSummary(): string {
        const scripts = Array.from(document.querySelectorAll(
            'script[src^="chrome-extension://"], script[src^="moz-extension://"], script[src^="safari-extension://"]'))
            .map(s => (s as HTMLScriptElement).src);

        return [
            scripts.length > 0
                ? 'подключены скрипты расширений: ' + scripts.join(', ')
                : 'скрипты расширения на странице не найдены',
            w().cpcsp_chrome_nmcades ? 'объект расширения есть' : 'объекта расширения нет',
        ].join('; ');
    }

    /** Версия расширения через штатный запрос шима. Отвечает контент-скрипт; если его нет — null по таймауту. */
    extensionVersion(): Promise<string | null> {
        const plugin = w().cadesplugin;
        if (typeof plugin?.get_extension_version !== 'function') {
            return Promise.resolve(null);
        }

        return new Promise((resolve) => {
            const timer = setTimeout(() => resolve(null), 2000);
            try {
                plugin.get_extension_version((v: string) => {
                    clearTimeout(timer);
                    resolve(v);
                });
            } catch {
                clearTimeout(timer);
                resolve(null);
            }
        });
    }

    private loadApi(): Promise<void> {
        if (w().cadesplugin) {
            return Promise.resolve();
        }

        if (!this.apiLoading) {
            // Настройки шима читаются до его загрузки: свои диалоги установки он рисовать не должен.
            w().cadesplugin_load_timeout = this.timeoutMs;
            w().cadesplugin_skip_extension_install = true;
            w().cadesplugin_untrusted_sites_disabled_callback = (message: unknown) => {
                this.untrustedSiteMessage = typeof message === 'string' && message
                    ? message
                    : 'Сайт отсутствует в списке доверенных узлов КриптоПро ЭЦП Browser plug-in.';
            };

            this.apiLoading = new Promise<void>((resolve, reject) => {
                const script = document.createElement('script');
                script.src = this.shimUrl;
                // SPA-роутеры пересобирают head; помеченный узел фреймворки (Blazor) не трогают,
                // иначе после навигации скрипт плагина исчезает вместе со своим состоянием.
                script.setAttribute('data-permanent', '');
                script.onload = () => {
                    // onload приходит и для файла, который загрузился, но не выполнился (например,
                    // вместо скрипта пришла HTML-страница). Тогда объекта плагина нет.
                    if (!w().cadesplugin || typeof w().cadesplugin.async_spawn !== 'function') {
                        this.apiLoading = null;
                        reject(new CadesError('PLUGIN_UNAVAILABLE',
                            'Скрипт cadesplugin_api.js загрузился с ' + this.shimUrl
                            + ', но объект cadesplugin не создан. Проверьте, что по этому адресу отдаётся именно скрипт плагина.'));
                        return;
                    }

                    this.state.shimLoadedByUs = true;
                    // Расширение подключается шимом асинхронно, поэтому перехват успевает встать раньше него.
                    this.watchPluginObject(w().cadesplugin);
                    resolve();
                };
                script.onerror = () => {
                    this.apiLoading = null;
                    reject(new CadesError('PLUGIN_UNAVAILABLE',
                        'Не удалось загрузить cadesplugin_api.js по адресу ' + this.shimUrl + ' — файл отсутствует на сервере.'));
                };
                document.head.appendChild(script);
            });
        }

        return this.apiLoading;
    }

    /**
     * Перехватывает cadesplugin.set(): по нему расширение передаёт шиму объект плагина.
     * Если set() так и не вызван, а промис плагина разрешился — ошибка на стороне расширения.
     */
    private watchPluginObject(plugin: any): void {
        if (!plugin || typeof plugin.set !== 'function' || plugin.set.__cadesBrowserWatched) {
            return;
        }

        const original = plugin.set;
        const state = this.state;
        const watched = function (this: unknown, obj: unknown) {
            state.pluginObjectSet = obj !== undefined && obj !== null;
            return original.call(this, obj);
        } as ((obj: unknown) => unknown) & { __cadesBrowserWatched?: boolean };
        watched.__cadesBrowserWatched = true;
        plugin.set = watched;
        state.pluginObjectSet = false;
    }
}

// Шим отвечает коротким «Плагин недоступен», по которому непонятно, что чинить.
// Дописываем полный список причин, начиная с самых частых.
function expandLoadError(text: string): string {
    if (!/плагин недоступен/i.test(text)) {
        return text;
    }

    return 'Плагин недоступен. Проверьте по порядку: '
        + '1) расширение КриптоПро в браузере установлено и включено (в Chrome это «Extension for CAdES Browser Plug-in»); '
        + '2) установлен сам КриптоПро ЭЦП Browser plug-in (не только расширение); '
        + '3) страница открыта по https — по http плагин работает только на localhost; '
        + '4) сайт есть в списке доверенных узлов плагина, если список включён администратором.';
}
