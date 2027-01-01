/**
 * Вход через Google. Аккаунт общий с Atlas: тот же проект Supabase и тот же Google Client ID.
 * Все значения публичные (доступ к данным ограничивают правила RLS в базе), секретов здесь быть не должно.
 *
 * Google Cloud → APIs & Services → Credentials → этот Client ID → Authorized JavaScript origins
 * должен содержать https://ehroz.pro, иначе Google не покажет ни окно, ни кнопку.
 */
export const ACCOUNT = {
  supabaseUrl: 'https://uqfsxipvbccporjtsfoi.supabase.co',
  supabaseKey: 'sb_publishable_RWIWeSUBKWz4dGs35_b96w_pAT-HjV9',
  googleClientId: '969080874113-bigq8ia9m20e9qs0p5jrqou71nou0e5j.apps.googleusercontent.com',
  /** Вход разрешён только с этого адреса (превью и зеркало Google не пустит). */
  host: 'ehroz.pro',
  /** Сколько секунд человек проводит на сайте до окна Google. Считается по всем страницам визита. */
  promptAfter: 120,
  /** Через сколько дней окно можно показать снова. */
  promptEveryDays: 7,
};
