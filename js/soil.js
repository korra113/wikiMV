/**
 * Wikimapia Viewer — модуль «Почва и биотоп» (soil.js) v2
 *
 * v3: тип местности определяется по OSM (Overpass) + рельеф + SoilGrids; добавлены биотопы
 *     «Сосняк сфагновый», «Торфяная выработка», «Песчаный карьер», уверенность классификации.
 *
 * Цепочка загрузки данных SoilGrids:
 *  1. WCS через воркер (MapServer GeoTIFF).
 *  2. REST API через воркер (при сбое WCS).
 *  3. Прямой REST API к rest.isric.org без воркера (если оба воркер-запроса не сработали).
 */
(function () {
  'use strict';
  const WM = window.WM = window.WM || {};

  const SOILGRIDS_API = 'https://rest.isric.org/soilgrids/v2.0/properties/query';
  const PROXY = 'https://weather-soil-proxy.sylar1907942.workers.dev/';
  // Вставьте сюда полученный URL из Yandex Cloud Functions:
  const YANDEX_PROXY = 'https://functions.yandexcloud.net/d4e100u26krnn0mkl3ma';
  
  const CACHE_TTL = 30 * 60 * 1000;
  const soilCache = new Map();
  const terrainCache = new Map();
  let abortController = null;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (x, x0, x1, y0, y1) => y0 + (y1 - y0) * clamp((x - x0) / (x1 - x0), 0, 1);
  const r1 = v => Math.round(v * 10) / 10;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  const sgn = v => (v > 0 ? '+' : '') + v;

  function ensureStyles() {
    if (document.getElementById('gx-shared-style')) return;
    const st = document.createElement('style');
    st.id = 'gx-shared-style';
    st.textContent = `
.gx-bar{height:8px;border-radius:6px;background:var(--bg-primary);border:1px solid var(--border);overflow:hidden}
.gx-bar>i{display:block;height:100%;border-radius:6px;transition:width .5s}
.gx-row{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;margin:5px 0}
.gx-row b{white-space:nowrap}
.gx-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:6px;margin:8px 0}
.gx-stat{border:1px solid var(--border);border-radius:9px;padding:6px 8px;background:var(--bg-primary)}
.gx-stat small{display:block;color:var(--text-muted);font-size:10.5px;line-height:1.2}
.gx-stat b{font-size:13px;color:var(--text-main)}
.gx-note{font-size:11.5px;line-height:1.45;color:var(--text-muted)}
.gx-insights{margin:10px 0 0;padding:8px 10px;border-radius:9px;border:1px dashed var(--border);background:var(--bg-primary);font-size:12px;line-height:1.5;color:var(--text-main)}
.gx-insights div{margin:3px 0}
.gx-tabs{display:flex;gap:4px;margin:6px 0 8px}
.gx-tab{flex:1;border:1px solid var(--border);background:var(--bg-primary);color:var(--text-main);border-radius:8px;padding:6px 2px;font-size:11.5px;cursor:pointer}
.gx-tab.active{border-color:var(--accent);color:var(--accent);font-weight:700}
.gx-table{width:100%;border-collapse:collapse;font-size:11px;color:var(--text-main)}
.gx-table th,.gx-table td{padding:3px 4px;border-bottom:1px solid var(--border);text-align:right;font-weight:500}
.gx-table th{color:var(--text-muted);font-size:10px}
.gx-table th:first-child,.gx-table td:first-child{text-align:left}
.gx-factor{display:flex;gap:6px;font-size:11.5px;line-height:1.4;margin:3px 0;color:var(--text-main)}
.gx-fpts{font-weight:800;min-width:34px;text-align:right}
.gx-svg{width:100%;height:auto;display:block}
.gx-svg text{fill:var(--text-muted)}
.gx-split{display:flex;gap:10px;align-items:center}
.gx-pill{display:inline-block;font-size:10.5px;font-weight:700;border:1px solid var(--border);border-radius:20px;padding:1px 8px}
.gx-alt{display:flex;align-items:center;gap:8px;font-size:11.5px;margin:4px 0}
.gx-alt .gx-bar{flex:1}
`;
    document.head.appendChild(st);
  }

  const BIOTOPES = [
    {
      id: 'acid_sand_dry', title: 'Сухой кислый бор / Беломошник на песках',
      soilTypeRu: 'Подзол иллювиально-железистый / Псаммозем песчаный',
      profile: { ph: 4.6, sand: 75, clay: 6, soc: 60, cn: 24, wet: 0.15, cfvo: 5 },
      description: 'Бедная, лёгкая, быстро дренируемая почва с кислой реакцией и широким C:N. Характерна для сухих сосновых боров, вересковых пустошей и песчаных террас.',
      trees: ['Сосна обыкновенная (Pinus sylvestris)', 'Берёза повислая', 'Можжевельник'],
      plants: ['Вереск обыкновенный', 'Брусника', 'Толокнянка', 'Белоус торчащий', 'Ягель (Cladonia)'],
      fungi: {
        spring: ['Строчок сосновый (Gyromitra ambigua)', 'Саркосфера корончатая'],
        summer: ['Боровик сосновый (Boletus pinophilus)', 'Маслёнок зернистый', 'Лисичка настоящая', 'Сыроежка ломкая'],
        autumn: ['Белый гриб сосновый', 'Польский гриб (Imleria badia)', 'Маслёнок поздний', 'Зеленушка', 'Рядовка серая', 'Моховик жёлто-бурый'],
        winter: ['Лишайники Cladonia (наземный ягель)', 'Смолянка сосновая']
      },
      foragingTip: 'Быстрее всех биотопов прогревается весной и мгновенно откликается на тёплые дожди. Но в жару слой сгорает за 2–3 дня.'
    },
    {
      id: 'pine_loam_mixed', title: 'Сосняк зеленомошно-черничный / Супесчаный смешанный бор',
      soilTypeRu: 'Дерново-подзолистая супесчаная / Подзол глубокий',
      profile: { ph: 5.0, sand: 55, clay: 12, soc: 80, cn: 20, wet: 0.4, cfvo: 6 },
      description: 'Средняя по влагообеспеченности почва: достаточно дренажа, чтобы не закисать, и достаточно запаса воды, чтобы слой держался 1–2 недели.',
      trees: ['Сосна обыкновенная', 'Ель', 'Берёза бородавчатая', 'Осина'],
      plants: ['Черника', 'Брусника', 'Кукушкин лён', 'Дикранум', 'Ортилия однобокая'],
      fungi: {
        spring: ['Строчок обыкновенный', 'Шапочка сморчковая'],
        summer: ['Белый гриб сосновый', 'Подосиновик', 'Маслёнок обыкновенный', 'Лисичка'],
        autumn: ['Белый гриб', 'Польский гриб', 'Маслята', 'Рыжик сосновый', 'Груздь настоящий'],
        winter: ['Зимний опёнок (Flammulina velutipes)']
      },
      foragingTip: 'Универсальный «грибной» биотоп. Лучшие места — опушки, просеки и склоны с зелёными мхами и черникой.'
    },
    {
      id: 'acid_wet_peat', title: 'Торфяник / Моховое сфагновое верховое болото',
      soilTypeRu: 'Торфяно-глеевая / Олиготрофная органогенная',
      profile: { ph: 4.1, sand: 15, clay: 15, soc: 130, cn: 35, wet: 0.95, cfvo: 2 },
      description: 'Сильнокислая переувлажнённая почва с мощным слоем неразложившейся органики. Корням не хватает кислорода, азот связан в недоступных формах.',
      trees: ['Берёза пушистая / карликовая', 'Сосна болотная низкорослая', 'Ива ушастая'],
      plants: ['Сфагнум (Sphagnum)', 'Клюква болотная', 'Голубика топяная', 'Багульник болотный', 'Пушица влагалищная', 'Росянка'],
      fungi: {
        spring: ['Мицена болотная', 'Болетина болотная'],
        summer: ['Подберёзовик болотный (Leccinum holopus)', 'Сыроежка болотная', 'Моховик болотный'],
        autumn: ['Моховик топяной', 'Подберёзовик болотный белый', 'Паутинник болотный', 'Чага берёзовая (Inonotus obliquus)'],
        winter: ['Чага берёзовая']
      },
      foragingTip: 'Главная база ягодников (клюква, голубика). В засуху грибной слой концентрируется по окраинам болот. Идите только по проверенным тропам: зыбун.'
    },
    {
      id: 'alder_fen', title: 'Ольшаник / Низинное травяное болото',
      soilTypeRu: 'Торфяно-перегнойно-глеевая эутрофная',
      profile: { ph: 6.0, sand: 20, clay: 22, soc: 120, cn: 17, wet: 0.95, cfvo: 2 },
      description: 'Богатое, но сырое место: проточное грунтовое увлажнение, мягкий торф, высокая биологическая активность. Грибы растут по кочкам.',
      trees: ['Ольха чёрная (Alnus glutinosa)', 'Берёза пушистая', 'Ива пепельная', 'Черёмуха'],
      plants: ['Таволга вязолистная', 'Осока острая', 'Кочедыжник женский', 'Крапива двудомная', 'Подмаренник болотный'],
      fungi: {
        spring: ['Дисцина щитовидная', 'Стробилюрус сочный'],
        summer: ['Подберёзовик болотный', 'Сыроежка жёлтая', 'Подгруздок белый'],
        autumn: ['Опёнок осенний', 'Вешенка', 'Чешуйчатка золотистая'],
        winter: ['Вешенка обыкновенная', 'Фламмулина']
      },
      foragingTip: 'В жару здесь сохраняется влага, но сборы идут по кочкам и валежу. Нужны высокие сапоги.'
    },
    {
      id: 'acid_loam_mesic', title: 'Ельник-зеленомошник / Смешанный суглинистый лес',
      soilTypeRu: 'Дерново-подзолистая тяжелосуглинистая',
      profile: { ph: 5.2, sand: 32, clay: 28, soc: 85, cn: 18, wet: 0.5, cfvo: 5 },
      description: 'Умеренно кислая, влагоёмкая и богатая минералами почва. Оптимальна для еловых и берёзово-еловых ассоциаций со стабильным водным режимом.',
      trees: ['Ель европейская (Picea abies)', 'Берёза бородавчатая', 'Осина'],
      plants: ['Черника', 'Кислица обыкновенная', 'Майник двулистный', 'Щитовник мужской', 'Плаун годичный'],
      fungi: {
        spring: ['Строчок обыкновенный (Gyromitra esculenta)'],
        summer: ['Белый гриб еловый (Boletus edulis)', 'Подосиновик красный', 'Лисичка трубчатая', 'Сыроежка зелёная'],
        autumn: ['Белый гриб еловый', 'Груздь настоящий / чёрный', 'Рыжик еловый', 'Опёнок осенний', 'Волнушка розовая'],
        winter: ['Зимний опёнок (Flammulina velutipes)', 'Вешенка оранжевая']
      },
      foragingTip: 'Классический биотоп еловых белых и груздей. Долго удерживает влагу: даже через 10–12 дней после дождей сохраняется плодоношение.'
    },
    {
      id: 'neutral_rich_loam', title: 'Широколиственная дубрава / Богатый смешанный лес',
      soilTypeRu: 'Серая лесная / Дерново-карбонатная оподзоленная',
      profile: { ph: 6.4, sand: 38, clay: 24, soc: 90, cn: 13, wet: 0.45, cfvo: 4 },
      description: 'Оптимальная нейтральная почва с высоким содержанием гумуса, подвижного азота и кальция и сбалансированной микрофлорой.',
      trees: ['Дуб черешчатый (Quercus robur)', 'Липа мелколистная', 'Клён остролистный', 'Лещина'],
      plants: ['Медуница неясная', 'Сныть обыкновенная', 'Копытень европейский', 'Ландыш майский', 'Вороний глаз'],
      fungi: {
        spring: ['Сморчок деликатесный / конический', 'Шапочка сморчковая', 'Саркосцифа алая'],
        summer: ['Дубовик оливково-бурый', 'Белый гриб дубовый (Boletus reticulatus)', 'Полубелый гриб', 'Грабовик'],
        autumn: ['Боровик сетчатый', 'Дубовик крапчатый', 'Печёночница обыкновенная', 'Рядовка фиолетовая', 'Зонтик пёстрый'],
        winter: ['Трутовик лакированный (Рейши)', 'Аурикулярия уховидная']
      },
      foragingTip: 'Максимальное биоразнообразие микоризы: весной ищите сморчки по оврагам, а в августе–сентябре — мясистые дубовики и сетчатые белые.'
    },
    {
      id: 'alkaline_limestone', title: 'Известняковые склоны / Карбонатный биотоп',
      soilTypeRu: 'Рендзина / Перегнойно-карбонатная щелочная',
      profile: { ph: 7.7, sand: 40, clay: 20, soc: 60, cn: 12, wet: 0.3, cfvo: 18 },
      description: 'Щелочная почва с обилием свободного кальция на известняковых или мергелистых плитах.',
      trees: ['Ясень обыкновенный', 'Вяз шершавый', 'Граб', 'Дикая яблоня'],
      plants: ['Венерин башмачок', 'Мать-и-мачеха', 'Шалфей мутовчатый', 'Солнцецвет', 'Орхидные кальцефилы'],
      fungi: {
        spring: ['Сморчок степной / высокий (Morchella elata)'],
        summer: ['Шампиньон полевой', 'Сатанинский гриб (Rubroboletus satanas)', 'Сыроежка золотистая'],
        autumn: ['Рядовка тополевая', 'Шампиньон лесной', 'Паутинник триумфальный', 'Геоглоссум'],
        winter: ['Трутовик настоящий']
      },
      foragingTip: 'Кальцефильный биотоп. Осторожно: летом здесь часто встречается ядовитый сатанинский гриб и ложные дубовики.'
    },
    {
      id: 'heavy_clay_wet', title: 'Пойменная глина / Низинный влажный сырой лес',
      soilTypeRu: 'Аллювиально-луговая тяжелоглинистая / Глеевая',
      profile: { ph: 6.2, sand: 18, clay: 48, soc: 80, cn: 14, wet: 0.8, cfvo: 2 },
      description: 'Тяжёлая, липкая и холодная глина. Медленно прогревается, склонна к заболачиванию и образованию плотной корки.',
      trees: ['Ольха чёрная', 'Тополь белый', 'Ива ломкая', 'Черёмуха'],
      plants: ['Калужница болотная', 'Таволга вязолистная (лабазник)', 'Хвощ топяной', 'Осока острая', 'Ирис аировидный'],
      fungi: {
        spring: ['Стробилюрус сочный', 'Дисцина щитовидная'],
        summer: ['Подгруздок белый', 'Сыроежка жёлтая', 'Псатирелла водолюбивая'],
        autumn: ['Опёнок осенний северный', 'Трутовик чешуйчатый', 'Чешуйчатка золотистая', 'Вешенка'],
        winter: ['Вешенка обыкновенная (Pleurotus ostreatus)', 'Фламмулина']
      },
      foragingTip: 'В засушливое лето это спасательный круг грибника — влага удерживается, даже когда верхние боры скрипят от суши.'
    },
    {
      id: 'meadow_chernozem', title: 'Лугостепь / Опушки и поля на гумусных почвах',
      soilTypeRu: 'Чернозём выщелоченный / Лугово-чернозёмная',
      profile: { ph: 6.9, sand: 30, clay: 28, soc: 90, cn: 11, wet: 0.35, cfvo: 3 },
      description: 'Плодородная, богатая гумусом нейтральная почва открытых участков: лугов, степных балок, опушек и залежей.',
      trees: ['Дуб (на опушках)', 'Яблоня дикая', 'Боярышник', 'Шиповник'],
      plants: ['Клевер луговой', 'Шалфей луговой', 'Тимофеевка', 'Василёк', 'Ковыль (степные участки)'],
      fungi: {
        spring: ['Сморчок степной', 'Весенний гриб-зонтик'],
        summer: ['Шампиньон полевой', 'Опёнок луговой', 'Дождевик гигантский'],
        autumn: ['Зонтик пёстрый', 'Рядовка', 'Дождевики', 'Лугового опёнка «ведьмины кольца»'],
        winter: []
      },
      foragingTip: 'Грибы идут «кольцами» на лугах после тёплых дождей. Хороши шампиньоны и зонтики; проверяйте места: рядом с дорогами и полями возможны химикаты.'
    },
    {
      id: 'rocky_slope', title: 'Каменистый склон / Щебнистый бор',
      soilTypeRu: 'Щебнистая дерново-подзолистая / Литозём',
      profile: { ph: 5.6, sand: 45, clay: 12, soc: 45, cn: 20, wet: 0.2, cfvo: 40 },
      description: 'Мелкозём с большим количеством камней: быстро дренируется, но в каменистых «карманах» держит влагу и прогревается.',
      trees: ['Сосна', 'Берёза', 'Рябина', 'Ель (на тенистых склонах)'],
      plants: ['Брусника', 'Овсяница овечья', 'Чабрец', 'Костяника', 'Лишайники'],
      fungi: {
        spring: ['Строчок обыкновенный'],
        summer: ['Боровик', 'Лисичка', 'Сыроежка'],
        autumn: ['Белый гриб', 'Рядовка', 'Маслёнок'],
        winter: ['Лишайники']
      },
      foragingTip: 'Грибы жмутся к нижней части склонов и к карманам мелкозёма. На гребнях слой появляется только после затяжных дождей.'
    },
    {
      id: 'pine_sphagnum', title: 'Сосняк сфагновый / Заболоченный сосновый лес',
      soilTypeRu: 'Торфяно-подзолисто-глеевая / Торфянисто-глеевая',
      profile: { ph: 4.5, sand: 40, clay: 15, soc: 110, cn: 28, wet: 0.8, cfvo: 3 },
      description: 'Переходная зона между сухим бором и верховым болотом: сосна растёт на кочках, подстилка — сфагново-кустарничковая, уровень грунтовых вод держится в 20–40 см от поверхности.',
      trees: ['Сосна обыкновенная (болотная форма)', 'Берёза пушистая', 'Ель (в понижениях)'],
      plants: ['Сфагнум', 'Багульник болотный', 'Голубика', 'Клюква', 'Подбел', 'Пушица', 'Черника (на кочках)'],
      fungi: {
        spring: ['Строчок обыкновенный (на сухих гривах)'],
        summer: ['Подберёзовик болотный', 'Моховик болотный', 'Сыроежка болотная'],
        autumn: ['Моховик зелёный', 'Маслёнок болотный (Suillus flavidus)', 'Польский гриб (на гривах)', 'Паутинник болотный', 'Горькушка'],
        winter: ['Чага берёзовая']
      },
      foragingTip: 'Грибы — на сухих гривах и кочках у основания сосен, ягоды (клюква, голубика) — в мочажинах. Идите по краю, не выходя на открытый сфагновый ковёр.'
    },
    {
      id: 'peat_cutting', title: 'Торфяная выработка / Карты и обводнённые торфяные карьеры',
      soilTypeRu: 'Торфяная остаточная / Постпирогенная органогенная',
      profile: { ph: 5.2, sand: 30, clay: 20, soc: 80, cn: 22, wet: 0.7, cfvo: 3 },
      description: 'Бывшие торфоразработки: прямоугольные карты, канавы и валы, местами обводнённые, местами сухие. Верхний слой торфа снят или перемешан, поэтому почва молодая, неоднородная, зарастает берёзой, ивой, иван-чаем и тростником.',
      trees: ['Берёза повислая и пушистая (самосев)', 'Ива козья / пепельная', 'Сосна (подрост на валах)', 'Осина'],
      plants: ['Иван-чай', 'Пушица', 'Тростник', 'Хвощ', 'Подорожник', 'Мать-и-мачеха', 'Сабельник', 'Ситник'],
      fungi: {
        spring: ['Строчок (на сухих валах)', 'Сморчковая шапочка по гарям'],
        summer: ['Подберёзовик обыкновенный (под молодой берёзой)', 'Сыроежки', 'Маслёнок обыкновенный'],
        autumn: ['Подберёзовики', 'Подосиновик (под осиной)', 'Козляк', 'Моховик', 'Опёнок осенний (на пнях)'],
        winter: ['Чага берёзовая']
      },
      foragingTip: 'Грибы идут по валам и бровкам между картами, под молодой берёзой и осиной. Осторожно: обводнённые карты глубокие, берега торфа обрываются, а выработки склонны к торфяным пожарам.'
    },
    {
      id: 'sand_quarry', title: 'Песчаный карьер / Пионерные заросли на песках',
      soilTypeRu: 'Псаммозём первичный / Карьерно-отвальный (молодая почва)',
      profile: { ph: 5.8, sand: 85, clay: 6, soc: 15, cn: 25, wet: 0.1, cfvo: 8 },
      description: 'Вскрытый или недавно рекультивированный песок. Гумусового горизонта почти нет, вода уходит мгновенно. На отвалах — пионерная растительность, молодые сосновые посадки и берёзовый самосев, по днищу карьера обычно есть обводнённые понижения.',
      trees: ['Сосна обыкновенная (посадки, самосев)', 'Берёза повислая', 'Ива', 'Осина (по краям)'],
      plants: ['Овсяница овечья', 'Тимофеевка степная', 'Пижма', 'Мать-и-мачеха', 'Козлятник', 'Чабрец', 'Ястребинка', 'Лишайники Cladonia'],
      fungi: {
        spring: ['Строчок (под молодыми соснами)'],
        summer: ['Маслёнок поздний (под молодой сосной)', 'Лисичка', 'Сыроежки'],
        autumn: ['Маслята', 'Болетус зернистый', 'Рядовка серая и жёлто-бурая', 'Моховик', 'Зеленушка'],
        winter: []
      },
      foragingTip: 'Грибы — только под посадками сосны старше 8–10 лет, у стенок карьера и вдоль дорог. На голом песке плодоношения нет. Берегитесь осыпающихся откосов и глубоких обводнённых карьеров.'
    },
    {
      id: 'cropland_field', title: 'Пашня / Агроценоз, сады и молодые залежи',
      soilTypeRu: 'Агродерново-подзолистая / Пахотный чернозём (антропогенно изменённая)',
      profile: { ph: 6.2, sand: 35, clay: 24, soc: 55, cn: 11, wet: 0.35, cfvo: 3 },
      description: 'Обрабатываемая или недавно заброшенная земля (пашня, сенокос, сад). Верхний горизонт перемешан вспашкой, микориза в глубине поля разрушена, много нитрофилов и сорной флоры.',
      trees: ['Ива / берёза (по межам и лесополосам)', 'Яблоня / плодовые (в садах)', 'Шиповник', 'Клён американский'],
      plants: ['Пырей ползучий', 'Одуванчик', 'Полынь', 'Ромашка непахучая', 'Бодяк полевой', 'Лебеда'],
      fungi: {
        spring: ['Сморчок степной (по старым залежам)', 'Энтолома садовая (в старых садах)'],
        summer: ['Шампиньон полевой (по краям залежей)', 'Дождевик', 'Навозник белый'],
        autumn: ['Рядовка лиловоногая (синеножка)', 'Шампиньон луговой', 'Луговой опёнок', 'Зонтик (на лесополосах)'],
        winter: []
      },
      foragingTip: 'На самой распаханной пашне грибов нет — ищите в лесополосах, по межам, на старых непаханых залежах и под старыми садовыми деревьями. Не собирайте рядом с обработанными пестицидами полями!'
    },
    {
      id: 'shrub_edge', title: 'Кустарниковые заросли / Молодой мелколесье-подрост',
      soilTypeRu: 'Дерновая / Дерново-подзолистая слаборазвитая (сукцессионная стадия)',
      profile: { ph: 5.7, sand: 42, clay: 18, soc: 65, cn: 15, wet: 0.45, cfvo: 6 },
      description: 'Зарастающие вырубки, опушки, речные террасы и кустарниковые пустоши (высота яруса 2–7 м). Хорошо прогревается солнцем, активный отпад молодой листвы.',
      trees: ['Берёза повислая (молодняк)', 'Ива козья / серая', 'Осина (поросль)', 'Орешник (лещина)', 'Сосна (самосев)'],
      plants: ['Иван-чай (кипрей)', 'Малина лесная', 'Таволга', 'Вейник наземный', 'Земляника', 'Крапива'],
      fungi: {
        spring: ['Сморчковая шапочка (под молодыми осинами и ивами)', 'Строчок обыкновенный'],
        summer: ['Подберёзовик обыкновенный', 'Маслёнок (под молодым сосняком)', 'Подосиновик (под молодой осиной)'],
        autumn: ['Подберёзовик', 'Подосиновик', 'Опёнок осенний (по старым пням)', 'Волнушка розовая'],
        winter: ['Фламмулина (на старых ивах)']
      },
      foragingTip: 'Отличный биотоп для «быстрых» пионерных сборов: подберёзовики, подосиновики и маслята здесь стартуют раньше, чем в тёмном спелом лесу, но в засуху слой быстро сходит.'
    }
  ];

  const SEASON_PRIOR = [0, 0.05, 0.05, 0.15, 0.3, 0.45, 0.6, 0.8, 1.0, 1.0, 0.85, 0.3, 0.08];
  const SEASONS = [['spring', '🌸 Весна'], ['summer', '☀️ Лето'], ['autumn', '🍂 Осень'], ['winter', '❄️ Зима']];
  const MONTHS_PREP = ['', 'январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];

  function seasonOfMonth(m) {
    if (m >= 3 && m <= 5) return 'spring';
    if (m >= 6 && m <= 8) return 'summer';
    if (m >= 9 && m <= 11) return 'autumn';
    return 'winter';
  }

  // =========================================================================
  // СЕТЬ И ДИАГНОСТИКА
  // =========================================================================
  const debugTraceLog = [];

  function logTrace(item) {
    debugTraceLog.unshift({
      time: new Date().toLocaleTimeString(),
      ...item
    });
    if (debugTraceLog.length > 25) debugTraceLog.pop();
  }

  async function fetchJson(url, timeoutMs, outer, channelName = 'Direct') {
    const ctl = new AbortController();
    const t0 = performance.now();
    let timedOut = false;

    const onAbort = () => ctl.abort();
    if (outer) {
      if (outer.aborted) throw new DOMException('Aborted', 'AbortError');
      outer.addEventListener('abort', onAbort, { once: true });
    }

    const tm = setTimeout(() => {
      timedOut = true;
      ctl.abort();
    }, timeoutMs);

    try {
      const res = await fetch(url, { signal: ctl.signal });
      const elapsed = Math.round(performance.now() - t0);
      const text = await res.text();

      if (!res.ok) {
        logTrace({
          channel: channelName,
          url,
          status: `HTTP ${res.status}`,
          ok: false,
          ms: elapsed,
          error: text.slice(0, 120)
        });
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 80)}`);
      }

      let json = JSON.parse(text);
      if (json && typeof json.contents === 'string') json = JSON.parse(json.contents);

      logTrace({
        channel: channelName,
        url,
        status: '200 OK',
        ok: true,
        ms: elapsed,
        error: null
      });
      return json;
    } catch (err) {
      const elapsed = Math.round(performance.now() - t0);
      const isAbort = err.name === 'AbortError' || err instanceof DOMException;
      const statusText = timedOut
        ? `⏱️ Таймаут (> ${timeoutMs / 1000} сек)`
        : (isAbort ? '⏹️ Отменён' : `❌ ${err.message || 'Ошибка CORS / сети'}`);

      logTrace({
        channel: channelName,
        url,
        status: statusText,
        ok: false,
        ms: elapsed,
        error: err.message
      });
      throw err;
    } finally {
      clearTimeout(tm);
      if (outer) outer.removeEventListener('abort', onAbort);
    }
  }

  async function fetchWithFallback(url, timeoutMs = 6000, signal, reqName = 'Meteo/Elevation') {
    try {
      return await fetchJson(url, timeoutMs, signal, `${reqName} (Direct)`);
    } catch (e) {
      if (signal && signal.aborted) throw e;
    }
    const enc = encodeURIComponent(url);

    // Первым делом пробуем наши надёжные прокси (Cloudflare + Yandex параллельно через Promise.any)
    try {
      const privateProxies = [
        fetchJson(PROXY + '?url=' + enc, timeoutMs, signal, `${reqName} (CF Worker)`)
      ];
      if (YANDEX_PROXY && !YANDEX_PROXY.includes('YOUR_FUNCTION_ID')) {
        privateProxies.push(
          fetchJson(YANDEX_PROXY + '?url=' + enc, timeoutMs, signal, `${reqName} (Yandex Function)`)
        );
      }
      return await Promise.any(privateProxies);
    } catch (e) {
      if (signal && signal.aborted) throw e;
    }

    // Если оба наших сервера недоступны — запасные публичные CORS-прокси
    return await Promise.any([
      fetchJson('https://allorigins.hexlet.app/raw?url=' + enc, timeoutMs, signal, `${reqName} (AllOrigins)`),
      fetchJson('https://api.codetabs.com/v1/proxy?quest=' + enc, timeoutMs, signal, `${reqName} (CodeTabs)`)
    ]);
  }



  function renderDebugAccordion() {
    if (!debugTraceLog.length) return '';
    // Показываем последние 20 записей вместо 8, чтобы не терять быстрые запросы OSM
    const rows = debugTraceLog.slice(0, 20).map(tr => {
      const col = tr.ok ? '#16a34a' : '#ef4444';
      return `
        <div style="padding:5px 0; border-bottom:1px solid var(--border); font-size:11px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <b>${esc(tr.channel)}</b>
            <span style="color:${col}; font-weight:700;">${esc(tr.status)} (${tr.ms} мс)</span>
          </div>
          <div style="margin-top:2px; word-break:break-all; font-family:monospace; font-size:10px;">
            <a href="${esc(tr.url)}" target="_blank" rel="noopener" style="color:var(--accent); text-decoration:underline;">🔗 Открыть URL запроса в новой вкладке ↗</a>
          </div>
          ${tr.error ? `<div style="color:#ef4444; font-size:10px; margin-top:2px;">⚠️ ${esc(tr.error)}</div>` : ''}
        </div>`;
    }).join('');

    return `
      <details style="margin-top:12px; border:1px dashed var(--border); border-radius:9px; padding:6px 10px; background:var(--bg-primary);">
        <summary style="cursor:pointer; font-weight:700; font-size:11.5px; color:var(--text-muted); user-select:none;">
          🐞 Журнал сетевых запросов (Debug Log: последние ${Math.min(debugTraceLog.length, 20)})
        </summary>
        <div style="margin-top:8px;">${rows}</div>
      </details>
    `;
  }

  function renderRawDataAccordion(ctx) {
    if (!ctx) return '';
    const safePayload = {
      timestamp: new Date().toISOString(),
      coordinates: { lat: ctx.lat, lon: ctx.lon },
      soilGrids: ctx.soil || null,
      agroMeteo: ctx.agro || null,
      terrainDEM: ctx.terrain || null,
      osmLandCover: ctx.lc || null
    };

    const jsonStr = JSON.stringify(safePayload, null, 2);

    return `
      <details style="margin-top:8px; border:1px dashed var(--border); border-radius:9px; padding:6px 10px; background:var(--bg-primary);">
        <summary style="cursor:pointer; font-weight:700; font-size:11.5px; color:var(--text-muted); user-select:none; display:flex; justify-content:space-between; align-items:center;">
          <span>📦 Исходные сырые данные (Raw JSON: SoilGrids, Метео, Рельеф, OSM)</span>
        </summary>
        <div style="margin-top:8px; display:flex; flex-direction:column; gap:6px;">
          <div style="display:flex; justify-content:flex-end;">
            <button type="button" class="btn btn-secondary" id="btn-soil-copy-raw-json" style="font-size:11px; padding:4px 10px;">
              📋 Скопировать сырой JSON
            </button>
          </div>
          <pre id="soil-raw-json-pre" style="max-height:240px; overflow:auto; background:var(--bg-secondary); border:1px solid var(--border); border-radius:6px; padding:8px; font-family:monospace; font-size:10.5px; line-height:1.35; user-select:text; margin:0; white-space:pre-wrap; word-break:break-word;">${esc(jsonStr)}</pre>
        </div>
      </details>
    `;
  }

  // =========================================================================
  // ПОЧВА: ISRIC SoilGrids 2.0 (WCS -> Worker REST -> Direct REST)
  // =========================================================================
  const SG_DEPTHS = ['0-5cm', '5-15cm', '15-30cm', '30-60cm'];
  const SG_LABELS = ['0–5', '5–15', '15–30', '30–60'];
  const SG_W = [5, 10, 15, 30];
  const SG_CONV = {
    phh2o: v => v / 10, sand: v => v / 10, clay: v => v / 10, silt: v => v / 10,
    soc: v => v / 10, nitrogen: v => v / 100, cec: v => v / 10, cfvo: v => v / 10, bdod: v => v / 100
  };

  function computeHydroProps(sandPct, clayPct, socGkg = 30, bdodVal = null, orgIdx = null) {
    const soc = (socGkg != null && isFinite(socGkg)) ? Number(socGkg) : 30;
    const S = clamp((Number(sandPct) || 0) / 100, 0.01, 0.98);
    const C = clamp((Number(clayPct) || 0) / 100, 0.01, 0.8);
    const OM = clamp(soc * 1.724 / 10, 0.1, 8);

    // 1. Минеральная часть (Saxton & Rawls 2006)
    const t1500t = -0.024 * S + 0.487 * C + 0.006 * OM + 0.005 * S * OM - 0.013 * C * OM + 0.068 * S * C + 0.031;
    let pwp = t1500t + (0.14 * t1500t - 0.02);
    const t33t = -0.251 * S + 0.195 * C + 0.011 * OM + 0.006 * S * OM - 0.027 * C * OM + 0.452 * S * C + 0.299;
    let fc = t33t + (1.283 * t33t * t33t - 0.374 * t33t - 0.015);
    const tS33t = 0.278 * S + 0.034 * C + 0.022 * OM - 0.018 * S * OM - 0.027 * C * OM - 0.584 * S * C + 0.078;
    const tS33 = tS33t + (0.636 * tS33t - 0.107);
    pwp = Math.max(0.02, pwp);
    fc = Math.max(pwp + 0.04, fc);

    let ths;
    if (bdodVal && bdodVal > 0.3 && bdodVal < 2.2) ths = clamp(1 - (bdodVal / 2.65), fc + 0.03, 0.9);
    else ths = clamp(fc + tS33 - 0.097 * S + 0.043, fc + 0.05, 0.62);

    const B = (Math.log(1500) - Math.log(33)) / (Math.log(fc) - Math.log(pwp));
    const lam = 1 / B;
    let ks = clamp(1930 * Math.pow(Math.max(0.001, ths - fc), 3 - lam), 0.1, 300);

    // 2. Органическая часть: плавное смешивание с торфом (раньше был жёсткий порог SOC ≥ 120)
    const f = orgIdx != null ? clamp(orgIdx, 0, 1) : clamp((soc - 60) / 120, 0, 1);
    if (f > 0) {
      const peat = { ths: 0.86, fc: 0.58, pwp: 0.22, ks: 12 };
      ths = ths * (1 - f) + peat.ths * f;
      fc = fc * (1 - f) + peat.fc * f;
      pwp = pwp * (1 - f) + peat.pwp * f;
      ks = Math.exp(Math.log(ks) * (1 - f) + Math.log(peat.ks) * f);
    }
    ths = Math.max(ths, fc + 0.03);

    let drainage;
    if (ks < 2.5) drainage = { label: 'Плохо дренируемая', tone: '#ef4444', note: 'вода застаивается, лужи и колеи держатся долго' };
    else if (ks < 10) drainage = { label: 'Медленный дренаж', tone: '#f97316', note: 'после дождей долго сыро' };
    else if (ks < 40) drainage = { label: 'Хороший дренаж', tone: '#16a34a', note: 'избыток воды уходит за 1–2 суток' };
    else drainage = { label: 'Очень быстрый дренаж', tone: '#0284c7', note: 'вода уходит почти мгновенно, почва быстро сохнет' };

    return {
      thetaS: Math.round(ths * 100) / 100, fc: Math.round(fc * 100) / 100, pwp: Math.round(pwp * 100) / 100,
      awc: Math.round((fc - pwp) * 100) / 100, ks: r1(ks), drainage
    };
  }


  function buildSoilGridsUrl(lat, lon) {
    const params = new URLSearchParams();
    params.set('lat', lat.toFixed(5));
    params.set('lon', lon.toFixed(5));
    Object.keys(SG_CONV).forEach(p => params.append('property', p));
    SG_DEPTHS.forEach(d => params.append('depth', d));
    params.append('value', 'mean');
    return `${SOILGRIDS_API}?${params.toString()}`;
  }

  // Загрузка SoilGrids по цепочке: WCS (воркер) -> REST (воркер) -> REST напрямую
  let isricOutageUntil = 0; // Временная метка блокировки при падении серверов ISRIC

  async function fetchSoilGridsRaw(lat, lon, signal) {
    // 1. Проверяем предохранитель: если сервер лежал недавно, не мучаем пользователя
    const now = Date.now();
    if (now < isricOutageUntil) {
      const waitSec = Math.ceil((isricOutageUntil - now) / 1000);
      logTrace({
        channel: 'SoilGrids (CircuitBreaker)',
        url: 'rest.isric.org',
        status: `⏸️ Пропуск (сервер ISRIC недоступен ещё ${waitSec} с)`,
        ok: false,
        ms: 0,
        error: 'Кластер SoilGrids не отвечает. Запросы временно приостановлены.'
      });
      throw new Error('Кластер ISRIC SoilGrids временно недоступен (сбой на стороне Нидерландов)');
    }

    // 2. Ставим жёсткий общий лимит на ВСЮ цепочку (максимум 9 секунд на всё про всё!)
    const totalCapCtl = new AbortController();
    const totalCapTimer = setTimeout(() => totalCapCtl.abort(), 12000);
    const onOuterAbort = () => totalCapCtl.abort();
    if (signal) signal.addEventListener('abort', onOuterAbort, { once: true });

    const stepSignal = totalCapCtl.signal;
    let json = null;
    let fatalServerOutage = false;

    console.groupCollapsed(`[SoilGrids Chain] Запрос профиля [${lat.toFixed(4)}, ${lon.toFixed(4)}]`);

    try {
      // ШАГ 1: WCS через Cloudflare Worker (таймаут 3.5 с)
      try {
        const wcsUrl = `${PROXY}?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&force=wcs`;
        // Даём WCS честные 8.5 секунд — он успеет вернуть данные даже при дневной нагрузке ISRIC
        json = await fetchJson(wcsUrl, 8500, stepSignal, 'SoilGrids (CF Worker WCS)');
      } catch (e) {
        if (stepSignal.aborted && signal?.aborted) throw e;
        // Если ошибка 502/503/504 — сервер ISRIC наглухо мёртв
        if (/502|503|504/.test(e.message)) fatalServerOutage = true;
      }

      // ШАГ 2: Резерв Yandex Cloud Function (таймаут 4 с) — если не фатальный сбой серверов ISRIC
      if (!fatalServerOutage && (!json?.properties?.layers?.length) && YANDEX_PROXY && !YANDEX_PROXY.includes('YOUR_FUNCTION_ID')) {
        try {
          const yandexUrl = `${YANDEX_PROXY}?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}`;
          json = await fetchJson(yandexUrl, 4000, stepSignal, 'SoilGrids (Yandex Function)');
        } catch (e) {
          if (stepSignal.aborted && signal?.aborted) throw e;
          if (/502|503|504/.test(e.message)) fatalServerOutage = true;
        }
      }

      // ШАГ 3: REST API через CF Worker (таймаут 4 с)
      if (!fatalServerOutage && (!json?.properties?.layers?.length)) {
        try {
          const restWorkerUrl = `${PROXY}?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&force=rest`;
          json = await fetchJson(restWorkerUrl, 4000, stepSignal, 'SoilGrids (CF Worker REST)');
        } catch (e) {
          if (stepSignal.aborted && signal?.aborted) throw e;
          if (/502|503|504/.test(e.message)) fatalServerOutage = true;
        }
      }

      // ШАГ 4: Прямой REST к rest.isric.org (только если живы и осталось время)
      if (!fatalServerOutage && (!json?.properties?.layers?.length)) {
        try {
          const directUrl = buildSoilGridsUrl(lat, lon);
          json = await fetchJson(directUrl, 4500, stepSignal, 'SoilGrids (ISRIC Direct REST)');
        } catch (e) {
          if (stepSignal.aborted && signal?.aborted) throw e;
          if (/502|503|504/.test(e.message)) fatalServerOutage = true;
        }
      }
    } finally {
      clearTimeout(totalCapTimer);
      if (signal) signal.removeEventListener('abort', onOuterAbort);
      console.groupEnd();
    }

    // Если был зафиксирован фатальный сбой серверов ISRIC или таймаут по общему лимиту:
    const layers = json?.properties?.layers;
    if (!layers || !layers.length) {
      // Активируем предохранитель на 3 минуты, чтобы следующие клики были мгновенными
      isricOutageUntil = Date.now() + 25 * 1000;
      throw new Error('Серверы ISRIC SoilGrids не отвечают (таймаут или ошибка кластера)');
    }

    // Сброс предохранителя при успехе
    isricOutageUntil = 0;

    const get = (name, label) => {
      const l = layers.find(x => x.name === name);
      const d = l && l.depths && l.depths.find(x => x.label === label);
      const v = d && d.values ? d.values.mean : null;
      return v == null ? null : SG_CONV[name](v);
    };

    return SG_DEPTHS.map((d, i) => {
      const o = { label: SG_LABELS[i] };
      Object.keys(SG_CONV).forEach(k => { o[k] = get(k, d); });
      return o;
    });
  }

  function buildSoil(profile) {
    if (!profile) return null;
    const wavg = (k, n) => {
      let s = 0, w = 0;
      for (let i = 0; i < n; i++) {
        if (profile[i][k] != null) { s += profile[i][k] * SG_W[i]; w += SG_W[i]; }
      }
      return w ? s / w : null;
    };

    const top = k => (profile[0][k] != null ? profile[0][k] : profile[1][k]);
    const deep = k => (profile[2][k] != null ? profile[2][k] : profile[1][k]);

    const ph = top('phh2o');
    const sandRaw = wavg('sand', 3);
    const clayRaw = wavg('clay', 3);

    if (ph == null && sandRaw == null && clayRaw == null) return null;

    const sand = Math.round(sandRaw ?? 40);
    const clay = Math.round(clayRaw ?? 20);
    let silt = wavg('silt', 3);
    silt = Math.round(silt != null ? silt : Math.max(0, 100 - sand - clay));

    // SOC по горизонтам: подстилка (0-5), средний (5-15), корнеобитаемый (15-30)
    const socTop = Math.round(top('soc') ?? 30);
    const socMid = Math.round(profile[1].soc ?? socTop);
    const socDeep = Math.round(deep('soc') ?? 20);
    const socRoot = Math.round(wavg('soc', 3) ?? socTop);
    // Индекс «органичности» 0..1: SoilGrids на лесных и торфяных почвах Нечерноземья даёт
    // сходные значения, поэтому он используется только как мягкий признак, а не как «детектор болота».
    const orgIndex = clamp((socTop * 0.3 + socMid * 0.4 + socDeep * 0.3 - 50) / 100, 0, 1);

    const nitrogen = r1(top('nitrogen') ?? 2.0);
    const cec = r1(top('cec') ?? wavg('cec', 3) ?? 15);
    const cfvo = r1(wavg('cfvo', 3) ?? 4);

    // Плотность сложения (вверху и на глубине)
    const bdodTop = r1(top('bdod') ?? 1.1);
    const bdodDeep = r1(deep('bdod') ?? 1.3);

    const phSub = profile[1]?.phh2o != null ? profile[1].phh2o : (profile[2]?.phh2o ?? ph);
    // C:N. Азот SoilGrids в органике сильно завышен (даёт C:N ≈ 8–10 даже у торфа), поэтому
    // сначала считаем «сырое» значение, а при нереалистично узком C:N на органогенной почве
    // заменяем его эмпирической оценкой по SOC и pH.
    const cnRaw = (nitrogen > 0 && socTop > 0) ? r1(socTop / nitrogen) : null;
    let cn = cnRaw, cnEstimated = false;
    if (cnRaw == null || (cnRaw < 13 && socRoot >= 50)) {
      cn = r1(clamp(13 + socRoot * 0.12 - (ph - 5.0) * 3, 10, 38));
      cnEstimated = true;
    }

    // Дифференциация глины по глубине (вымывание / оподзоливание)
    const clayTop = profile[0]?.clay ?? clay;
    const clayDeep = profile[2]?.clay ?? profile[1]?.clay ?? clay;
    const clayDiff = Math.round(clayDeep - clayTop);

    return {
      ph: r1(ph), phSub: r1(phSub), phDiff: r1(phSub - ph),
      sand, clay, silt,
      soc: socTop, socMid, socDeep, socRoot, orgIndex,
      nitrogen, cn, cnRaw, cnEstimated, cec, cfvo,
      bdod: bdodTop, bdodDeep,
      clayDiff,
      profile,
      hydro: computeHydroProps(sand, clay, socRoot, bdodDeep, orgIndex)
    };
  }

 async function getOfflineSoilFallback(lat, lon) {
    if (!WM.offlineArea || typeof WM.offlineArea.getCachedSoil !== 'function') return null;
    const hit = (await WM.offlineArea.getCachedSoil(lat, lon, 700))
      || (await WM.offlineArea.getCachedSoil(lat, lon, 3000))
      || (await WM.offlineArea.getCachedSoil(lat, lon, 20000));
    if (!hit) return null;
    return { ...hit, _fromOffline: true };
  }

  async function getSoilGrids(lat, lon, signal) {
    const key = `${lat.toFixed(3)}_${lon.toFixed(3)}`;
    const hit = soilCache.get(key);
    if (hit && Date.now() - hit.t < 24 * 3600 * 1000) return hit.data;

    if (!navigator.onLine) {
      const off = await getOfflineSoilFallback(lat, lon);
      if (off) return off;
      throw new Error('Офлайн: для этой зоны нет загруженных точек SoilGrids');
    }

    try {
      const data = buildSoil(await fetchSoilGridsRaw(lat, lon, signal));
      soilCache.set(key, { t: Date.now(), data });
      return data;
    } catch (err) {
      if (signal && signal.aborted) throw err;
      const off = await getOfflineSoilFallback(lat, lon);
      if (off) return off;
      throw err;
    }
  }

  // =========================================================================
  // РЕЛЬЕФ
  // =========================================================================
  function aspectInfo(deg) {
    if (deg == null) return { name: 'Равнинный плакор', icon: '🟢', note: 'Плоский рельеф: влага распределяется равномерно, без выраженного стока.' };
    if (deg >= 337.5 || deg < 22.5) return { name: 'Северный склон (С)', icon: '❄️', note: 'Меньше всего солнца. Весной прогревается позже, но летом сохраняет прохладу и влагу.' };
    if (deg < 67.5) return { name: 'Северо-восточный склон (СВ)', icon: '🌤️', note: 'Мягкое утреннее солнце, устойчивая влажность.' };
    if (deg < 112.5) return { name: 'Восточный склон (В)', icon: '🌅', note: 'Прогрев первыми лучами, раннее испарение росы.' };
    if (deg < 157.5) return { name: 'Юго-восточный склон (ЮВ)', icon: '☀️', note: 'Хорошо прогреваемый склон. Весенний старт на 5–7 дней раньше.' };
    if (deg < 202.5) return { name: 'Южный склон (Ю)', icon: '🔥', note: 'Максимум инсоляции. Весной оттаивает на 10–14 дней раньше (первые сморчки), в засуху быстро пересыхает.' };
    if (deg < 247.5) return { name: 'Юго-западный склон (ЮЗ)', icon: '🌇', note: 'Очень тёплый склон вечернего солнца, быстрый сход снега.' };
    if (deg < 292.5) return { name: 'Западный склон (З)', icon: '⛅', note: 'Наветренная сторона для атлантических циклонов, умеренно тёплый.' };
    return { name: 'Северо-западный склон (СЗ)', icon: '🌧️', note: 'Часто перехватывает осадки, прохладный влажный микроклимат.' };
  }

  function bearingName(deg) {
    const a = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'];
    return a[Math.round(deg / 45) % 8];
  }

  function buildTerrainFromElevations(z, rings, dirs, fromOffline = false) {
    const zc = z[0];
    const ring = k => z.slice(1 + k * 8, 9 + k * 8);

    let sxx = 0, sx = 0, syy = 0, sy = 0;
    ring(0).forEach((zj, j) => {
      const x = dirs[j][1] * rings[0], y = dirs[j][0] * rings[0];
      sx += (zj - zc) * x; sxx += x * x; sy += (zj - zc) * y; syy += y * y;
    });
    const dzdx = sx / sxx, dzdy = sy / syy;
    const slopeDeg = r1(Math.atan(Math.hypot(dzdx, dzdy)) * 180 / Math.PI);

    let aspectDeg = null;
    if (slopeDeg >= 1.5) {
      let a = Math.atan2(-dzdx, -dzdy) * 180 / Math.PI;
      if (a < 0) a += 360;
      aspectDeg = Math.round(a);
    }

    const avg = arr => arr.reduce((s, v) => s + v, 0) / arr.length;
    const deltaLocal = r1(avg(ring(0)) - zc);
    const rel300 = r1(zc - avg(ring(1)));
    const rel750 = r1(zc - avg(ring(2)));
    const all = z.slice(1);
    const zMin = Math.min(...all, zc), zMax = Math.max(...all, zc);
    const range750 = r1(zMax - zMin);
    const hLow = r1(zc - zMin);
    const relPos = range750 > 0 ? (zc - zMin) / range750 : 0.5;

    let lowIdx = -1, lowZ = zc;
    all.forEach((v, i) => { if (v < lowZ - 0.2) { lowZ = v; lowIdx = i; } });
    let lowestDir = null, lowestDist = null;
    if (lowIdx >= 0) {
      const k = Math.floor(lowIdx / 8), j = lowIdx % 8;
      lowestDist = rings[k];
      let b = Math.atan2(dirs[j][1], dirs[j][0]) * 180 / Math.PI;
      if (b < 0) b += 360;
      lowestDir = Math.round(b);
    }

    const isFlat = range750 < 3;
    const isDepression = deltaLocal >= 0.6 && slopeDeg <= 3.5;
    const isValleyBottom = !isFlat && (rel300 <= -1.5 || relPos <= 0.12) && slopeDeg <= 4.5;
    const isRidge = !isFlat && rel300 >= 2 && relPos >= 0.85;

    let wet = 0.5 + clamp(-rel300 / 6, -0.4, 0.4) + (deltaLocal > 0 ? clamp(deltaLocal / 3, 0, 0.2) : 0) - clamp(slopeDeg / 20, 0, 0.3);
    if (isFlat) wet += 0.1;
    const wetness = clamp(wet, 0, 1);

    const asp = aspectInfo(aspectDeg);
    return {
      elevationM: Math.round(zc), slopeDeg, aspectDeg, aspectName: asp.name, icon: asp.icon, note: asp.note,
      deltaLocal, rel300, rel750, hLow, relPos, range750, lowestDir, lowestDist,
      isFlat, isDepression, isValleyBottom, isRidge, wetness,
      _fromOffline: !!fromOffline
    };
  }

  async function fetchTerrain(lat, lon, signal) {
    const key = `${lat.toFixed(4)}_${lon.toFixed(4)}`;
    const hit = terrainCache.get(key);
    if (hit && Date.now() - hit.t < 24 * 3600 * 1000) return hit.data;

    const rings = [100, 300, 750];
    const dirs = [[1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071]];
    const cosLat = Math.cos(lat * Math.PI / 180);
    const lonScale = 111139 * (cosLat > 0.05 ? cosLat : 1);
    const pts = [[lat, lon]];
    rings.forEach(r => dirs.forEach(d => pts.push([lat + d[0] * r / 111139, lon + d[1] * r / lonScale])));

    if (!navigator.onLine) {
      const offZ = await sampleElevationsFromOfflineDem(pts);
      if (offZ) {
        const out = buildTerrainFromElevations(offZ, rings, dirs, true);
        terrainCache.set(key, { t: Date.now(), data: out });
        return out;
      }
      return null;
    }

    try {
      const url = `https://api.open-meteo.com/v1/elevation?latitude=${pts.map(p => p[0].toFixed(6)).join(',')}&longitude=${pts.map(p => p[1].toFixed(6)).join(',')}`;
      const data = await fetchWithFallback(url, 5000, signal);
      if (data && Array.isArray(data.elevation) && data.elevation.length >= pts.length) {
        const out = buildTerrainFromElevations(data.elevation, rings, dirs, false);
        terrainCache.set(key, { t: Date.now(), data: out });
        return out;
      }
    } catch (e) {
      if (signal && signal.aborted) throw e;
      console.warn('[Soil] Не удалось загрузить рельеф из сети, пробуем офлайн DEM:', e);
    }

    const offZ = await sampleElevationsFromOfflineDem(pts);
    if (offZ) {
      const out = buildTerrainFromElevations(offZ, rings, dirs, true);
      terrainCache.set(key, { t: Date.now(), data: out });
      return out;
    }
    return null;
  }

  // =========================================================================
  // ПОКРОВ ПО OpenStreetMap (Overpass) — главный признак для болот, карьеров, торфоразработок
  // SoilGrids (250 м, статистическая модель) почти не различает лес, болото и выработку,
  // поэтому тип местности берём из карты, а почву используем как уточняющий признак.
  // =========================================================================
  const OVERPASS_KEY = 'ovp_EV05aAhEX8JcD7JlrS5NoMyptMf2vkLi';
  const OVERPASS_MIRRORS = [
    `https://api.overpass.ch/v1/${OVERPASS_KEY}/interpreter`,
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass-api.de/api/interpreter'
  ];
  const landCache = new Map();

  async function fetchOverpassLandCover(lat, lon, signal) {
    if (!navigator.onLine) return null;
    const la = lat.toFixed(6), lo = lon.toFixed(6);
    const q = `[out:json][timeout:4];
      is_in(${la},${lo})->.a;
      (
        way(pivot.a)["natural"];
        way(pivot.a)["landuse"];
        relation(pivot.a)["natural"];
        relation(pivot.a)["landuse"];
        nwr(around:220,${la},${lo})["natural"~"^(wood|wetland|sand|heath|scree|bare_rock|water)$"];
        nwr(around:220,${la},${lo})["landuse"~"^(forest|quarry|peat_cutting|meadow|farmland|orchard|vineyard|allotments)$"];
        nwr(around:150,${la},${lo})["waterway"~"^(river|stream|canal)$"];
      );
      out tags;`;

    // Общий лимит 3.8 секунды, чтобы Overpass никогда не задерживал карту
    const capCtl = new AbortController();
    const capTm = setTimeout(() => capCtl.abort(), 3800);
    const onOuter = () => capCtl.abort();
    if (signal) {
      if (signal.aborted) { clearTimeout(capTm); return null; }
      signal.addEventListener('abort', onOuter, { once: true });
    }

    try {
      for (const mirrorUrl of OVERPASS_MIRRORS) {
        if (capCtl.signal.aborted) break;
        const t0 = performance.now();
        const channelName = mirrorUrl.includes('overpass.ch') ? 'OSM (overpass.ch)' : `OSM (${new URL(mirrorUrl).hostname})`;
        const debugUrl = `${mirrorUrl}?data=${encodeURIComponent(q)}`;
        try {
          const res = await fetch(mirrorUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'Accept': 'application/json' },
            body: 'data=' + encodeURIComponent(q),
            signal: capCtl.signal
          });
          const elapsed = Math.round(performance.now() - t0);
          if (res.ok) {
            const data = await res.json();
            logTrace({ channel: channelName, url: debugUrl, status: '200 OK', ok: true, ms: elapsed, error: null });
            if (data && Array.isArray(data.elements)) {
              return parseLandCover(data.elements);
            }
          } else {
            logTrace({ channel: channelName, url: debugUrl, status: `HTTP ${res.status}`, ok: false, ms: elapsed, error: '' });
          }
        } catch (e) {
          const elapsed = Math.round(performance.now() - t0);
          logTrace({ channel: channelName, url: debugUrl, status: capCtl.signal.aborted ? '⏱️ Таймаут (> 3.8 с)' : `❌ ${e.message}`, ok: false, ms: elapsed, error: e.message });
        }
      }
    } finally {
      clearTimeout(capTm);
      if (signal) signal.removeEventListener('abort', onOuter);
    }
    return null;
  }

  function applyOsmMvtKind(lc, kind, isInside) {
    const WL_RANK = { bog: 4, fen: 3, swamp: 2, marsh: 2, wetland: 1 };
    const WL_MAP = { bog: 'bog', string_bog: 'bog', fen: 'fen', swamp: 'swamp', marsh: 'marsh', reedbed: 'marsh', wet_meadow: 'marsh', saltmarsh: 'marsh', tidalflat: 'marsh', wetland: 'wetland' };
    const addTag = (s) => { if (!lc.tags.includes(s)) lc.tags.push(s); };

    if (WL_MAP[kind]) {
      const wk = WL_MAP[kind];
      if (!lc.wetland || WL_RANK[wk] > WL_RANK[lc.wetland]) lc.wetland = wk;
      addTag('wetland (' + kind + ')');
      lc.hasAny = true;
    } else if (kind === 'forest' || kind === 'wood') {
      if (isInside || !lc.hasAny) lc.forest = true;
      addTag('forest (OSM MVT)');
      lc.hasAny = true;
    } else if (kind === 'quarry') {
      if (isInside || !lc.quarry) lc.quarry = lc.quarry || 'unknown';
      addTag('quarry');
      lc.hasAny = true;
    } else if (kind === 'peat_cutting') {
      lc.peatWorks = true;
      if (!lc.quarry) lc.quarry = 'peat';
      addTag('peat_cutting');
      lc.hasAny = true;
    } else if (kind === 'sand' || kind === 'beach') {
      lc.sand = true;
      addTag(kind);
      lc.hasAny = true;
    } else if (kind === 'heath') {
      lc.heath = true;
      addTag('heath');
      lc.hasAny = true;
    } else if (kind === 'scrub') {
      lc.shrub = true;
      lc.scrub = true;
      addTag('scrub');
      lc.hasAny = true;
    } else if (/^(grassland|meadow|grass|village_green)$/.test(kind)) {
      if (isInside || !lc.forest) lc.grass = true;
      addTag(kind);
      lc.hasAny = true;
    } else if (/^(farmland|farmyard|orchard|vineyard|allotments)$/.test(kind)) {
      if (isInside || !lc.forest) lc.farm = true;
      if (kind === 'orchard' || kind === 'vineyard') lc.orchard = true;
      addTag(kind);
      lc.hasAny = true;
    } else if (kind === 'water') {
      if (isInside) lc.water = true;
      addTag('water');
      lc.hasAny = true;
    } else if (kind === 'bare_rock') {
      lc.rock = true;
      addTag('bare_rock');
      lc.hasAny = true;
    } else if (kind === 'scree' || kind === 'shingle') {
      lc.scree = true;
      addTag(kind);
      lc.hasAny = true;
    } else if (/^(residential|industrial|commercial|retail|construction|landfill)$/.test(kind)) {
      if (isInside) lc.urban = true;
      addTag(kind);
      lc.hasAny = true;
    }
  }

  function mergeLandCoverSources(overpassLc, mvtLc, vegData, esaWaterVal) {
    const lc = overpassLc ? {
      ...overpassLc,
      tags: [...(overpassLc.tags || [])],
      sources: ['Overpass']
    } : {
      ok: true, hasAny: false, wetland: null, forest: false, leaf: null, planted: false,
      quarry: null, peatWorks: false, sand: false, heath: false, scrub: false, shrub: false,
      grass: false, farm: false, orchard: false, irrigated: false, saline: false,
      sparse: false, openClearing: false, forestEdge: false,
      water: false, rock: false, scree: false, urban: false, tags: [], sources: []
    };
    if (lc.scrub) lc.shrub = true;
    lc.sparse = !!lc.sparse;
    lc.openClearing = !!lc.openClearing;
    lc.forestEdge = !!lc.forestEdge;

    // 1. Векторный OSM (Shortbread MVT + OMT)
    if (mvtLc && mvtLc.ok) {
      lc.sources.push('OSM MVT');
      (mvtLc.insideKinds || []).forEach(k => applyOsmMvtKind(lc, k, true));
      (mvtLc.nearKinds || []).forEach(k => applyOsmMvtKind(lc, k, false));
      if (mvtLc.buildingHit) lc.urban = true;
      if (mvtLc.nearRoad) lc.nearRoad = true;
      if (mvtLc.nearWaterway) {
        lc.nearWaterway = mvtLc.nearWaterway;
        if (mvtLc.nearWaterway.distM <= 55) lc.water = true;
      }
      if (mvtLc.parkName) lc.parkName = mvtLc.parkName;
    }

    // 2. Спутниковый покров GLC_FCS30D (30 м) и высота крон Canopy (1 м)
    if (vegData && vegData.glc) {
      const g = vegData.glc;
      lc.glc = g;
      lc.sources.push('GLC_FCS30D 30м');
      lc.hasAny = true;

      if (g.group === 'forest') {
        lc.forest = true;
        if (!lc.leaf && g.leaf) lc.leaf = g.leaf;
        if (g.evergreen !== null) lc.evergreen = g.evergreen;
        lc.closure = g.closure;
      } else if (g.group === 'wetland') {
        if (!lc.wetland) lc.wetland = g.wetland || 'wetland';
      } else if (g.group === 'cropland') {
        if (!lc.forest && !lc.wetland) lc.farm = true;
        if (g.orchard) lc.orchard = true;
        if (g.irrigated) lc.irrigated = true;
      } else if (g.group === 'grassland') {
        if (!lc.forest && !lc.wetland && !lc.farm) lc.grass = true;
      } else if (g.group === 'shrub') {
        lc.shrub = true;
        lc.scrub = true;
      } else if (g.group === 'sparse' || /разрежен/i.test(g.nameRu || '')) {
        lc.sparse = true;
      } else if (g.group === 'lichen') {
        lc.heath = true;
      } else if (g.group === 'saline') {
        lc.saline = true;
      } else if (g.group === 'bare') {
        if (g.rock) lc.rock = true;
        else if (!lc.quarry) lc.sand = true;
      } else if (g.group === 'urban') {
        lc.urban = true;
      } else if (g.group === 'water') {
        lc.water = true;
      }
    }

    if (vegData && vegData.canopy) {
      const cn = vegData.canopy;
      lc.canopy = cn;
      lc.sources.push('Canopy 1м');
      lc.hasAny = true;

      const meanM = cn.meanM != null ? cn.meanM : (cn.heightM || 0);
      const heightM = cn.heightM != null ? cn.heightM : meanM;
      const maxM = cn.maxM != null ? cn.maxM : heightM;

      // Разрешаем конфликты 30-метровой классификации с помощью точной 1-метровой высоты крон:
      if (cn.coverPct >= 35 && meanM >= 6.0 && !lc.urban) {
        // Реальный древостой >= 6 м (даже если на старой 30м карте пашня/луг)
        lc.forest = true;
      } else if (cn.coverPct < 10 && heightM < 2.0 && meanM < 2.0) {
        // Открытый участок без полога в самой точке (луг, пустошь, вырубка, поляна, пашня)
        lc.openClearing = true;
        if (maxM < 2.5) {
          // Деревьев нет даже в радиусе 50 м — снимаем грубый флаг леса из OSM/GLC
          lc.forest = false;
        } else {
          // Поляна/просвет на границе с древостоем
          lc.forestEdge = true;
          if (lc.glc && lc.glc.group === 'forest') lc.forest = false;
        }
      } else if (cn.coverPct >= 15 && meanM >= 2.0 && meanM < 7.0 && !lc.wetland) {
        lc.shrub = true;
      }
    }

    // 3. ESA WorldCover 10м (маска воды из demRelief)
    if (esaWaterVal === 1) {
      lc.water = true;
      if (!lc.sources.includes('ESA 10м')) lc.sources.push('ESA 10м');
    }

    if (!lc.sources.length) return null;
    lc.ok = true;
    return lc;
  }



  async function fetchLandCover(lat, lon, signal) {
    const key = `${lat.toFixed(4)}_${lon.toFixed(4)}`;
    const hit = landCache.get(key);
    if (hit && Date.now() - hit.t < 24 * 3600 * 1000) return hit.data;

    const mvtP = (WM.vectorRoads && typeof WM.vectorRoads.samplePointLandCover === 'function')
      ? WM.vectorRoads.samplePointLandCover(lat, lon).catch(() => null)
      : Promise.resolve(null);

    const vegP = (WM.canopy && typeof WM.canopy.sampleVegetationAt === 'function')
      ? WM.canopy.sampleVegetationAt(lat, lon, signal).catch(() => null)
      : Promise.resolve(null);

    const overpassP = navigator.onLine
      ? fetchOverpassLandCover(lat, lon, signal).catch(() => null)
      : Promise.resolve(null);

    const esaWaterSync = (WM.demRelief && typeof WM.demRelief.getWaterAtSync === 'function')
      ? WM.demRelief.getWaterAtSync(lat, lon)
      : null;

    const [mvtRes, vegRes, ovpRes] = await Promise.all([mvtP, vegP, overpassP]);

    if (signal && signal.aborted) return null;

    let merged = mergeLandCoverSources(ovpRes, mvtRes, vegRes, esaWaterSync);
    if (!merged && !navigator.onLine) {
      merged = await fetchLandCoverOffline(lat, lon);
    }

    if (merged) {
      landCache.set(key, { t: Date.now(), data: merged });
      if (landCache.size > 60) landCache.delete(landCache.keys().next().value);
    }
    return merged;
  }










  // =========================================================================
  // ОФЛАЙН-ИСТОЧНИКИ ДАННЫХ (ИЗ КЭША WM.offlineArea)
  // =========================================================================
  const AGRO_OFFLINE_LS_KEY = 'wm_soil_agro_cache_v1';

  function haversineMetersSoil(lat1, lon1, lat2, lon2) {
    const D = Math.PI / 180;
    const dLat = (lat2 - lat1) * D;
    const dLon = (lon2 - lon1) * D;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * D) * Math.cos(lat2 * D) * Math.sin(dLon / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function latLonToTileFrac(lat, lon, z) {
    const n = 1 << z;
    const x = ((lon + 180) / 360) * n;
    const rad = clamp(lat, -85.051128, 85.051128) * Math.PI / 180;
    const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
    const tx = clamp(Math.floor(x), 0, n - 1);
    const ty = clamp(Math.floor(y), 0, n - 1);
    return {
      tx, ty,
      fx: clamp(x - tx, 0, 0.999999),
      fy: clamp(y - ty, 0, 0.999999)
    };
  }

  async function decodeImageBlobToRgba(blob) {
    if (!blob) return null;
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(blob);
      const w = bmp.width, h = bmp.height;
      const canvas = typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(w, h)
        : Object.assign(document.createElement('canvas'), { width: w, height: h });
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bmp, 0, 0);
      if (bmp.close) bmp.close();
      return { w, h, data: ctx.getImageData(0, 0, w, h).data };
    }
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise((res, rej) => {
        const im = new Image();
        im.onload = () => res(im);
        im.onerror = rej;
        im.src = url;
      });
      const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      return { w, h, data: ctx.getImageData(0, 0, w, h).data };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function decodeDemPixel(data, idx, isMapbox) {
    const r = data[idx], g = data[idx + 1], b = data[idx + 2];
    if (isMapbox) return -10000 + ((r * 65536 + g * 256 + b) * 0.1);
    return (r * 256 + g + b / 256) - 32768;
  }

  function sampleDemRgbaBilinear(img, fx, fy, isMapbox) {
    const x = clamp(fx * (img.w - 1), 0, img.w - 1);
    const y = clamp(fy * (img.h - 1), 0, img.h - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const x1 = Math.min(img.w - 1, x0 + 1), y1 = Math.min(img.h - 1, y0 + 1);
    const dx = x - x0, dy = y - y0;
    const h00 = decodeDemPixel(img.data, (y0 * img.w + x0) * 4, isMapbox);
    const h10 = decodeDemPixel(img.data, (y0 * img.w + x1) * 4, isMapbox);
    const h01 = decodeDemPixel(img.data, (y1 * img.w + x0) * 4, isMapbox);
    const h11 = decodeDemPixel(img.data, (y1 * img.w + x1) * 4, isMapbox);
    return h00 * (1 - dx) * (1 - dy) + h10 * dx * (1 - dy) + h01 * (1 - dx) * dy + h11 * dx * dy;
  }

  async function sampleElevationsFromOfflineDem(pts) {
    if (!WM.offlineArea || typeof WM.offlineArea.readCachedBlob !== 'function') return null;

    const demCfg = (WM.demRelief && WM.demRelief.getConfig) ? WM.demRelief.getConfig() : { demSource: 'mapterhorn' };
    const sourcesMap = (WM.demRelief && WM.demRelief.getSources) ? WM.demRelief.getSources() : null;
    const srcKey = demCfg.demSource || 'mapterhorn';
    const rawUrls = (sourcesMap && sourcesMap[srcKey] && sourcesMap[srcKey].urls) || [
      'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp',
      'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
    ];
    const urlTemplates = Array.from(new Set([
      ...rawUrls,
      'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp',
      'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
    ]));

    const tryZooms = [14, 15, 13, 12, 11, 10, 9, 8];
    const tileCache = new Map();

    async function getElevationAt(lat, lon) {
      for (const z of tryZooms) {
        const { tx, ty, fx, fy } = latLonToTileFrac(lat, lon, z);
        for (const tpl of urlTemplates) {
          if (/elevation-tiles-prod|nextzen/i.test(tpl) && z > 15) continue;
          const url = tpl.replace(/\{z\}/g, z).replace(/\{x\}/g, tx).replace(/\{y\}/g, ty);
          let entry = tileCache.get(url);
          if (entry === undefined) {
            try {
              const blob = await WM.offlineArea.readCachedBlob(url);
              if (blob) {
                const img = await decodeImageBlobToRgba(blob);
                entry = img ? { img, isMapbox: /mapbox|terrain-rgb/i.test(tpl) } : null;
              } else {
                entry = null;
              }
            } catch (e) {
              entry = null;
            }
            tileCache.set(url, entry);
          }
          if (entry && entry.img) {
            return sampleDemRgbaBilinear(entry.img, fx, fy, entry.isMapbox);
          }
        }
      }
      return null;
    }

    const elevations = await Promise.all(pts.map(p => getElevationAt(p[0], p[1])));
    if (elevations.some(v => v == null || isNaN(v))) return null;
    return elevations;
  }

  // --- Минимальный парсер векторных тайлов Shortbread MVT (без зависимостей) ---
  async function decodeMvtLayers(buf) {
    let u8 = new Uint8Array(buf);
    if (u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('gzip');
      const stream = new Blob([u8]).stream().pipeThrough(ds);
      u8 = new Uint8Array(await new Response(stream).arrayBuffer());
    }
    const td = new TextDecoder('utf-8');

    function readVarint(arr, st) {
      let res = 0, mult = 1;
      while (st.pos < st.end) {
        const b = arr[st.pos++];
        res += (b & 0x7f) * mult;
        if ((b & 0x80) === 0) return res;
        mult *= 128;
      }
      return res;
    }

    function readVarint32(arr, st) {
      let res = 0, shift = 0;
      while (st.pos < st.end) {
        const b = arr[st.pos++];
        res |= (b & 0x7f) << shift;
        if ((b & 0x80) === 0) return res >>> 0;
        shift += 7;
      }
      return res >>> 0;
    }

    function skipField(arr, st, wireType) {
      if (wireType === 0) readVarint(arr, st);
      else if (wireType === 1) st.pos += 8;
      else if (wireType === 2) st.pos += readVarint32(arr, st);
      else if (wireType === 5) st.pos += 4;
      else st.pos = st.end;
    }

    function parseValue(arr, start, end) {
      const st = { pos: start, end };
      let val = null;
      while (st.pos < st.end) {
        const tag = readVarint32(arr, st);
        const fn = tag >> 3, wt = tag & 7;
        if (fn === 1 && wt === 2) {
          const len = readVarint32(arr, st);
          val = td.decode(arr.subarray(st.pos, st.pos + len));
          st.pos += len;
        } else if (fn === 7 && wt === 0) {
          val = !!readVarint32(arr, st);
        } else if ((fn === 4 || fn === 5) && wt === 0) {
          val = readVarint(arr, st);
        } else if (fn === 6 && wt === 0) {
          const n = readVarint32(arr, st);
          val = (n >>> 1) ^ -(n & 1);
        } else {
          skipField(arr, st, wt);
        }
      }
      return val;
    }

    function decodePolygonRings(geom) {
      const rings = [];
      let ring = null;
      let cx = 0, cy = 0, i = 0;
      while (i < geom.length) {
        const cmdInt = geom[i++];
        const cmd = cmdInt & 7, count = cmdInt >> 3;
        if (cmd === 1) {
          for (let k = 0; k < count && i + 1 < geom.length; k++) {
            const dx = geom[i++], dy = geom[i++];
            cx += (dx >>> 1) ^ -(dx & 1);
            cy += (dy >>> 1) ^ -(dy & 1);
            if (ring && ring.length >= 3) rings.push(ring);
            ring = [[cx, cy]];
          }
        } else if (cmd === 2) {
          for (let k = 0; k < count && i + 1 < geom.length; k++) {
            const dx = geom[i++], dy = geom[i++];
            cx += (dx >>> 1) ^ -(dx & 1);
            cy += (dy >>> 1) ^ -(dy & 1);
            if (ring) ring.push([cx, cy]);
          }
        } else if (cmd === 7) {
          if (ring && ring.length >= 3) rings.push(ring);
          ring = null;
        } else {
          break;
        }
      }
      if (ring && ring.length >= 3) rings.push(ring);
      return rings;
    }

    function parseFeature(arr, start, end, keys, vals) {
      const st = { pos: start, end };
      const tags = [], geom = [];
      let type = 0;
      while (st.pos < st.end) {
        const tag = readVarint32(arr, st);
        const fn = tag >> 3, wt = tag & 7;
        if (fn === 2 && wt === 2) {
          const e = st.pos + readVarint32(arr, st);
          while (st.pos < e) tags.push(readVarint32(arr, st));
        } else if (fn === 2 && wt === 0) {
          tags.push(readVarint32(arr, st));
        } else if (fn === 3 && wt === 0) {
          type = readVarint32(arr, st);
        } else if (fn === 4 && wt === 2) {
          const e = st.pos + readVarint32(arr, st);
          while (st.pos < e) geom.push(readVarint32(arr, st));
        } else if (fn === 4 && wt === 0) {
          geom.push(readVarint32(arr, st));
        } else {
          skipField(arr, st, wt);
        }
      }
      const props = {};
      for (let i = 0; i + 1 < tags.length; i += 2) {
        const k = keys[tags[i]];
        if (k != null) props[k] = vals[tags[i + 1]];
      }
      return { type, props, rings: type === 3 ? decodePolygonRings(geom) : null };
    }

    function parseLayer(arr, start, end) {
      const st = { pos: start, end };
      let name = '', extent = 4096;
      const keys = [], vals = [], rawFeats = [];
      while (st.pos < st.end) {
        const tag = readVarint32(arr, st);
        const fn = tag >> 3, wt = tag & 7;
        if (fn === 1 && wt === 2) {
          const len = readVarint32(arr, st);
          name = td.decode(arr.subarray(st.pos, st.pos + len));
          st.pos += len;
        } else if (fn === 2 && wt === 2) {
          const len = readVarint32(arr, st);
          rawFeats.push([st.pos, st.pos + len]);
          st.pos += len;
        } else if (fn === 3 && wt === 2) {
          const len = readVarint32(arr, st);
          keys.push(td.decode(arr.subarray(st.pos, st.pos + len)));
          st.pos += len;
        } else if (fn === 4 && wt === 2) {
          const len = readVarint32(arr, st);
          vals.push(parseValue(arr, st.pos, st.pos + len));
          st.pos += len;
        } else if (fn === 5 && wt === 0) {
          extent = readVarint32(arr, st) || 4096;
        } else {
          skipField(arr, st, wt);
        }
      }
      if (name !== 'land' && name !== 'water_polygons') return null;
      return {
        name,
        extent,
        features: rawFeats.map(([a, b]) => parseFeature(arr, a, b, keys, vals))
      };
    }

    const layers = {};
    const st = { pos: 0, end: u8.length };
    while (st.pos < st.end) {
      const tag = readVarint32(u8, st);
      const fn = tag >> 3, wt = tag & 7;
      if (fn === 3 && wt === 2) {
        const len = readVarint32(u8, st);
        const lyr = parseLayer(u8, st.pos, st.pos + len);
        if (lyr) layers[lyr.name] = lyr;
        st.pos += len;
      } else {
        skipField(u8, st, wt);
      }
    }
    return layers;
  }

  function pointInRings(px, py, rings) {
    if (!rings || !rings.length) return false;
    let inside = false;
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      if (ring.length < 3) continue;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0], yi = ring[i][1];
        const xj = ring[j][0], yj = ring[j][1];
        if (((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi)) {
          inside = !inside;
        }
      }
    }
    return inside;
  }

  function minDistToRingsSq(px, py, rings) {
    let best = Infinity;
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const ax = ring[j][0], ay = ring[j][1];
        const bx = ring[i][0], by = ring[i][1];
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
        t = clamp(t, 0, 1);
        const qx = ax + t * dx - px, qy = ay + t * dy - py;
        const d2 = qx * qx + qy * qy;
        if (d2 < best) best = d2;
      }
    }
    return best;
  }

  async function sampleOfflineShortbreadMvt(lat, lon) {
    if (!WM.offlineArea || typeof WM.offlineArea.readCachedBuffer !== 'function') return null;
    const tpls = [
      'https://vector.openstreetmap.org/shortbread_v1/{z}/{x}/{y}.mvt',
      'https://tile.openstreetmap.jp/data/osm/{z}/{x}/{y}.mvt'
    ];
    for (const z of [14, 13, 12, 11, 10]) {
      const { tx, ty, fx, fy } = latLonToTileFrac(lat, lon, z);
      for (const tpl of tpls) {
        const url = tpl.replace(/\{z\}/g, z).replace(/\{x\}/g, tx).replace(/\{y\}/g, ty);
        const buf = await WM.offlineArea.readCachedBuffer(url);
        if (!buf) continue;
        try {
          const layers = await decodeMvtLayers(buf);
          const tags = [];
          const mPerTile = 40075016.686 * Math.cos(lat * Math.PI / 180) / (1 << z);

          if (layers.water_polygons) {
            const ext = layers.water_polygons.extent;
            const px = fx * ext, py = fy * ext;
            for (const f of layers.water_polygons.features) {
              if (f.rings && pointInRings(px, py, f.rings)) {
                tags.push({ natural: 'water' });
                break;
              }
            }
          }

          if (layers.land) {
            const ext = layers.land.extent;
            const px = fx * ext, py = fy * ext;
            const maxUnitsNear = (90 / mPerTile) * ext;
            const maxUnitsNearSq = maxUnitsNear * maxUnitsNear;
            const insideKinds = new Set();
            const nearKinds = new Set();

            for (const f of layers.land.features) {
              const kind = f.props && f.props.kind;
              if (!kind || !f.rings) continue;
              if (pointInRings(px, py, f.rings)) insideKinds.add(String(kind));
              else if (minDistToRingsSq(px, py, f.rings) <= maxUnitsNearSq) nearKinds.add(String(kind));
            }

            const chosen = insideKinds.size ? insideKinds : nearKinds;
            chosen.forEach(kind => {
              if (kind === 'forest') tags.push({ natural: 'wood' });
              else if (/^(bog|string_bog|fen|swamp|marsh|wet_meadow)$/.test(kind)) tags.push({ natural: 'wetland', wetland: kind });
              else if (kind === 'quarry') tags.push({ landuse: 'quarry' });
              else if (kind === 'sand' || kind === 'beach') tags.push({ natural: kind });
              else if (/^(heath|scrub|grassland|bare_rock|scree|shingle)$/.test(kind)) tags.push({ natural: kind });
              else if (/^(meadow|grass|village_green|farmland|farmyard|orchard|vineyard|allotments|residential|industrial|commercial|retail|landfill)$/.test(kind)) {
                tags.push({ landuse: kind });
              }
            });
          }

          return { elements: tags.map(t => ({ tags: t })), z };
        } catch (e) {
          console.warn('[Soil] Ошибка разбора offline MVT:', e);
        }
      }
    }
    return null;
  }

  async function sampleOfflineEsaWaterCover(lat, lon) {
    if (!WM.offlineArea || typeof WM.offlineArea.readCachedBlob !== 'function') return null;
    const tpls = [
      'https://mapproxy.terrascope.be/mapproxy/wmts/esa-worldcover-map-10m-2021-v2_map/webmercator/{z}/{x}/{y}.png',
      'https://mapproxy.terrascope.be/mapproxy/wmts/esa-worldcover-map-10m-2020-v1_map/webmercator/{z}/{x}/{y}.png'
    ];
    const ESA_PALETTE = [
      { rgb: [0, 100, 0], tags: { natural: 'wood' } },
      { rgb: [255, 187, 34], tags: { natural: 'scrub' } },
      { rgb: [255, 255, 76], tags: { natural: 'grassland' } },
      { rgb: [240, 150, 255], tags: { landuse: 'farmland' } },
      { rgb: [250, 0, 0], tags: { landuse: 'residential' } },
      { rgb: [180, 180, 180], tags: { natural: 'sand' } },
      { rgb: [0, 100, 200], tags: { natural: 'water' } },
      { rgb: [0, 150, 160], tags: { natural: 'wetland', wetland: 'marsh' } },
      { rgb: [250, 230, 160], tags: { natural: 'heath' } }
    ];

    for (const z of [14, 13, 12, 11, 10]) {
      const padZ = String(z).padStart(2, '0');
      const { tx, ty, fx, fy } = latLonToTileFrac(lat, lon, z);
      for (const tpl of tpls) {
        const url = tpl.replace('{z}', padZ).replace('{x}', tx).replace('{y}', ty);
        const blob = await WM.offlineArea.readCachedBlob(url);
        if (!blob) continue;
        try {
          const img = await decodeImageBlobToRgba(blob);
          if (!img) continue;
          const px = clamp(Math.floor(fx * img.w), 0, img.w - 1);
          const py = clamp(Math.floor(fy * img.h), 0, img.h - 1);
          const idx = (py * img.w + px) * 4;
          if (img.data[idx + 3] < 64) continue;
          const r = img.data[idx], g = img.data[idx + 1], b = img.data[idx + 2];
          let best = null, bestD = 3200;
          for (const c of ESA_PALETTE) {
            const d = (r - c.rgb[0]) ** 2 + (g - c.rgb[1]) ** 2 + (b - c.rgb[2]) ** 2;
            if (d < bestD) { bestD = d; best = c; }
          }
          if (best) return { tags: best.tags, z };
        } catch (e) {}
      }
    }
    return null;
  }

  async function sampleOfflineCanopyForest(lat, lon) {
    if (!WM.offlineArea) return false;
    if (typeof WM.offlineArea.readCanopyV2Grid === 'function') {
      for (const z of [15, 14, 13, 12, 11]) {
        const { tx, ty, fx, fy } = latLonToTileFrac(lat, lon, z);
        const grid = await WM.offlineArea.readCanopyV2Grid(z, tx, ty, 5);
        if (grid === 'ZERO') return false;
        if (grid instanceof Uint8Array) {
          const px = clamp(Math.floor(fx * 256), 0, 255);
          const py = clamp(Math.floor(fy * 256), 0, 255);
          return (grid[py * 256 + px] / 5) >= 2.0;
        }
      }
    }
    if (typeof WM.offlineArea.readCachedBlob === 'function') {
      for (const z of [15, 14, 13, 12, 11]) {
        const { tx, ty, fx, fy } = latLonToTileFrac(lat, lon, z);
        const url = `https://forests.sylar1907942.workers.dev/tiles/height/${z}/${tx}/${ty}`;
        const blob = await WM.offlineArea.readCachedBlob(url);
        if (!blob) continue;
        try {
          const img = await decodeImageBlobToRgba(blob);
          if (!img) continue;
          const px = clamp(Math.floor(fx * img.w), 0, img.w - 1);
          const py = clamp(Math.floor(fy * img.h), 0, img.h - 1);
          const idx = (py * img.w + px) * 4;
          if (img.data[idx + 3] > 30 && img.data[idx + 1] >= 25) return true;
        } catch (e) {}
      }
    }
    return false;
  }

  async function fetchLandCoverOffline(lat, lon) {
    const [mvtRes, esaRes, canopyForest] = await Promise.all([
      sampleOfflineShortbreadMvt(lat, lon),
      sampleOfflineEsaWaterCover(lat, lon),
      sampleOfflineCanopyForest(lat, lon)
    ]);

    const elements = [];
    const offlineSources = [];
    if (mvtRes && mvtRes.elements.length) {
      elements.push(...mvtRes.elements);
      offlineSources.push(`OSM Shortbread z${mvtRes.z}`);
    }
    if (esaRes && (!mvtRes || !mvtRes.elements.length)) {
      elements.push({ tags: esaRes.tags });
      offlineSources.push(`ESA WorldCover z${esaRes.z}`);
    } else if (esaRes && esaRes.tags.natural === 'water') {
      elements.push({ tags: esaRes.tags });
      offlineSources.push(`ESA Вода z${esaRes.z}`);
    }
    if (canopyForest) {
      elements.push({ tags: { natural: 'wood' } });
      offlineSources.push('Canopy (лес ≥2м)');
    }

    if (!mvtRes && !esaRes && !canopyForest) return null;

    const lc = parseLandCover(elements);
    lc._fromOffline = true;
    lc._offlineSources = offlineSources;
    return lc;
  }

  function saveOfflineAgro(lat, lon, data) {
    if (!data) return;
    try {
      const list = JSON.parse(localStorage.getItem(AGRO_OFFLINE_LS_KEY) || '[]');
      const key = `${lat.toFixed(2)}_${lon.toFixed(2)}`;
      const filtered = (Array.isArray(list) ? list : []).filter(x => x && x.key !== key);
      filtered.unshift({ key, lat, lon, ts: Date.now(), data });
      localStorage.setItem(AGRO_OFFLINE_LS_KEY, JSON.stringify(filtered.slice(0, 8)));
    } catch (e) {}
  }

  function loadOfflineAgro(lat, lon) {
    try {
      const list = JSON.parse(localStorage.getItem(AGRO_OFFLINE_LS_KEY) || '[]');
      if (Array.isArray(list)) {
        const now = Date.now();
        let best = null, bestD = 50000;
        for (const item of list) {
          if (!item || !item.data || now - (item.ts || 0) > 10 * 24 * 3600 * 1000) continue;
          const d = haversineMetersSoil(lat, lon, item.lat, item.lon);
          if (d <= bestD) { bestD = d; best = item; }
        }
        if (best) {
          return { ...best.data, _fromOffline: true, _offlineTs: best.ts, _offlineDistM: Math.round(bestD) };
        }
      }
    } catch (e) {}

    // Фолбэк на погодный кэш инфо-панели (wm_weather_last_cache)
    try {
      const wRaw = JSON.parse(localStorage.getItem('wm_weather_last_cache') || 'null');
      if (wRaw && wRaw.data && wRaw.data.hourly && wRaw.key) {
        const [kLat, kLon] = wRaw.key.split('_').map(Number);
        if (isFinite(kLat) && isFinite(kLon) && haversineMetersSoil(lat, lon, kLat, kLon) <= 60000) {
          const h = wRaw.data.hourly;
          const d = wRaw.data.daily || {};
          const nowIso = new Date().toISOString().slice(0, 13) + ':00';
          let ni = (h.time || []).indexOf(nowIso);
          if (ni < 0) ni = Math.max(0, Math.floor((h.time || []).length / 2));
          const airT = h.temperature_2m?.[ni] ?? 10;
          const soilT0 = h.soil_temperature_0cm?.[ni] ?? airT;
          const soilT6 = h.soil_temperature_6cm?.[ni] ?? soilT0;
          const m0 = h.soil_moisture_0_to_1cm?.[ni] ?? 0.25;
          const m39 = h.soil_moisture_1_to_3cm?.[ni] ?? m0;
          const pDaily = d.precipitation_sum || [];
          const rain7 = r1(pDaily.slice(-7).reduce((s, v) => s + (Number(v) || 0), 0));
          return {
            rain3: r1(pDaily.slice(-3).reduce((s, v) => s + (Number(v) || 0), 0)),
            rain7,
            rain14: rain7,
            et7: 14,
            fcRain: 0,
            waterBalance: r1(rain7 - 14),
            lastBigRainAgo: null,
            tmin3: 4,
            shock: false,
            airT: r1(airT),
            dewSpread: 4,
            dewLikely: false,
            m0,
            m39,
            soilT0: r1(soilT0),
            soilT6: r1(soilT6),
            soilT18: r1(soilT6),
            series: d.time ? { dates: d.time, precip: pDaily.map(v => Number(v) || 0), tmax: [], tmin: [], todayI: Math.max(0, d.time.length - 1) } : null,
            _fromOffline: true,
            _offlineTs: wRaw.time || Date.now()
          };
        }
      }
    } catch (e) {}
    return null;
  }

  function parseLandCover(elements) {
    const lc = {
      ok: true, hasAny: false, wetland: null, forest: false, leaf: null, planted: false,
      quarry: null, peatWorks: false, sand: false, heath: false, scrub: false, grass: false,
      farm: false, water: false, rock: false, scree: false, urban: false, tags: []
    };
    const WL_RANK = { bog: 4, fen: 3, swamp: 2, marsh: 2, wetland: 1 };
    const WL_MAP = { bog: 'bog', string_bog: 'bog', fen: 'fen', swamp: 'swamp', mangrove: 'swamp', marsh: 'marsh', reedbed: 'marsh', wet_meadow: 'marsh', saltmarsh: 'marsh', tidalflat: 'marsh' };
    const addWetland = (kind) => {
      if (!lc.wetland || WL_RANK[kind] > WL_RANK[lc.wetland]) lc.wetland = kind;
    };
    const seen = new Set();
    const note = (s) => { if (!seen.has(s)) { seen.add(s); lc.tags.push(s); } };

    (elements || []).forEach(el => {
      const t = el.tags || {};
      let used = false;

      if (t.natural === 'wetland' || t.wetland) {
        addWetland(WL_MAP[t.wetland] || 'wetland');
        note('natural=wetland' + (t.wetland ? ' (' + t.wetland + ')' : '')); used = true;
      }
      if (t.natural === 'wood' || t.landuse === 'forest') {
        lc.forest = true;
        let leaf = t.leaf_type || null;
        const sp = String(t.species || t.genus || '').toLowerCase();
        if (!leaf && /pinus|picea|abies|larix/.test(sp)) leaf = 'needleleaved';
        if (!leaf && /betula|quercus|tilia|acer|populus|alnus/.test(sp)) leaf = 'broadleaved';
        if (leaf && (!lc.leaf || lc.leaf === leaf)) lc.leaf = leaf;
        else if (leaf && lc.leaf !== leaf) lc.leaf = 'mixed';
        if (t.planted === 'yes' || t.wood === 'planted') lc.planted = true;
        note((t.natural === 'wood' ? 'natural=wood' : 'landuse=forest') + (leaf ? ' (' + leaf + ')' : '')); used = true;
      }
      if (t.landuse === 'quarry') {
        const r = String(t.resource || '').toLowerCase();
        if (/peat/.test(r)) { lc.quarry = 'peat'; lc.peatWorks = true; }
        else if (/sand/.test(r)) lc.quarry = lc.quarry === 'peat' ? 'peat' : 'sand';
        else if (/gravel|gravel|aggregate/.test(r)) lc.quarry = lc.quarry || 'gravel';
        else if (r) lc.quarry = lc.quarry || 'other';
        else lc.quarry = lc.quarry || 'unknown';
        note('landuse=quarry' + (r ? ' (' + r + ')' : '')); used = true;
      }
      if (t.landuse === 'peat_cutting' || /peat/.test(String(t.resource || '')) || t.industrial === 'peat_cutting') {
        lc.peatWorks = true; if (!lc.quarry) lc.quarry = 'peat'; note('торфоразработка (peat)'); used = true;
      }
      if (t.natural === 'sand' || t.natural === 'beach') { lc.sand = true; note('natural=sand'); used = true; }
      if (t.natural === 'heath') { lc.heath = true; note('natural=heath'); used = true; }
      if (t.natural === 'scrub') { lc.scrub = true; note('natural=scrub'); used = true; }
      if (t.natural === 'grassland' || /^(meadow|grass|village_green)$/.test(t.landuse || '')) { lc.grass = true; note(t.natural ? 'natural=grassland' : 'landuse=' + t.landuse); used = true; }
      if (/^(farmland|farmyard|orchard|vineyard|allotments)$/.test(t.landuse || '')) { lc.farm = true; note('landuse=' + t.landuse); used = true; }
      if (t.natural === 'water') { lc.water = true; note('natural=water'); used = true; }
      if (t.natural === 'bare_rock') { lc.rock = true; note('natural=bare_rock'); used = true; }
      if (t.natural === 'scree' || t.natural === 'shingle') { lc.scree = true; note('natural=' + t.natural); used = true; }
      if (/^(residential|industrial|commercial|retail|construction|landfill)$/.test(t.landuse || '')) { lc.urban = true; note('landuse=' + t.landuse); used = true; }
      if (used) lc.hasAny = true;
    });

    // Открытый вид: если лес без явной породы, но есть болото, порода не определена
    return lc;
  }


  // =========================================================================
  // АГРОМЕТЕО (Open-Meteo)
  // =========================================================================
  async function fetchAgro(lat, lon, signal) {
    if (!navigator.onLine) {
      return loadOfflineAgro(lat, lon);
    }
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
        `&hourly=temperature_2m,dew_point_2m,precipitation,soil_temperature_0cm,soil_temperature_6cm,soil_temperature_18cm,soil_moisture_0_to_1cm,soil_moisture_3_to_9cm,soil_moisture_9_to_27cm` +
        `&daily=precipitation_sum,et0_fao_evapotranspiration,temperature_2m_max,temperature_2m_min&past_days=10&forecast_days=3&timezone=auto`;

      const data = await fetchWithFallback(url, 10000, signal, 'AgroMeteo');
      if (!data || !data.hourly || !data.daily) return loadOfflineAgro(lat, lon);
      const h = data.hourly, d = data.daily;

      const offset = data.utc_offset_seconds || 0;
      const nowStr = new Date(Date.now() + offset * 1000).toISOString();
      const nowHour = nowStr.slice(0, 13) + ':00';
      const todayStr = nowStr.slice(0, 10);
      let ni = h.time.indexOf(nowHour);
      if (ni < 0) { ni = h.time.length - 1; for (let i = 0; i < h.time.length; i++) if (h.time[i] > nowHour) { ni = Math.max(0, i - 1); break; } }
      let di = d.time.indexOf(todayStr);
      if (di < 0) di = Math.min(14, d.time.length - 1);

      const num = v => (v == null || isNaN(v) ? 0 : Number(v));
      const dsum = (arr, a, b) => { let s = 0; for (let i = Math.max(0, a); i <= Math.min(arr.length - 1, b); i++) s += num(arr[i]); return s; };
      const P = d.precipitation_sum || [], ET = d.et0_fao_evapotranspiration || [], TX = d.temperature_2m_max || [], TN = d.temperature_2m_min || [];

      const rain3 = dsum(P, di - 2, di), rain7 = dsum(P, di - 6, di), rain14 = dsum(P, di - 13, di);
      const et7 = dsum(ET, di - 6, di);
      const fcRain = dsum(P, di + 1, di + 2);
      const waterBalance = r1(rain7 - et7);

      let lastBigRainAgo = null;
      for (let k = 0; k <= 13; k++) { if (num(P[di - k]) >= 8) { lastBigRainAgo = k; break; } }

      let tmin3 = 99;
      for (let i = Math.max(0, di - 3); i <= di; i++) if (TN[i] != null) tmin3 = Math.min(tmin3, TN[i]);
      if (tmin3 === 99) tmin3 = 5;

      let shock = false;
      for (let i = Math.max(2, di - 4); i <= di; i++) {
        if (TX[i - 2] != null && TX[i] != null && TX[i - 2] - TX[i] >= 4.5 && rain7 >= 10) { shock = true; break; }
      }

      const hv = (arr, def) => (arr && arr[ni] != null ? arr[ni] : def);
      const airT = hv(h.temperature_2m, 10);
      const dew = hv(h.dew_point_2m, airT - 5);
      const m0 = hv(h.soil_moisture_0_to_1cm, 0.25);
      const m39 = hv(h.soil_moisture_3_to_9cm, m0);
      const t0 = hv(h.soil_temperature_0cm, airT);
      const t6 = hv(h.soil_temperature_6cm, t0);
      const t18 = hv(h.soil_temperature_18cm, t6);

      const s0 = Math.max(0, di - 13);
      const series = {
        dates: d.time.slice(s0), precip: P.slice(s0).map(num), tmax: TX.slice(s0), tmin: TN.slice(s0), todayI: di - s0
      };

      const agroOut = {
        rain3: r1(rain3), rain7: r1(rain7), rain14: r1(rain14), et7: r1(et7), fcRain: r1(fcRain), waterBalance,
        lastBigRainAgo, tmin3: r1(tmin3), shock, airT: r1(airT),
        dewSpread: r1(Math.abs(airT - dew)), dewLikely: Math.abs(airT - dew) <= 2.2,
        m0, m39, soilT0: r1(t0), soilT6: r1(t6), soilT18: r1(t18), series
      };
      saveOfflineAgro(lat, lon, agroOut);
      return agroOut;
    } catch (e) {
      if (signal && signal.aborted) throw e;
      console.warn('[Soil] Не удалось загрузить агрометео, пробуем кэш:', e);
      return loadOfflineAgro(lat, lon);
    }
  }

  // =========================================================================
  // ИНТЕРПРЕТАЦИИ
  // =========================================================================
  function usdaTexture(sand, clay, silt) {
    if (silt == null) silt = Math.max(0, 100 - (Number(sand) || 0) - (Number(clay) || 0));
    const T = (name, desc) => ({ name, desc });
    if (silt + 1.5 * clay < 15) return T('Песок (Sand)', 'Сыпучая почва, мгновенный дренаж, влагу почти не держит.');
    if (silt + 1.5 * clay >= 15 && silt + 2 * clay < 30) return T('Супесь (Loamy sand)', 'Отличная аэрация и дренаж; оптимум для сосновых боров.');
    if ((clay >= 7 && clay < 20 && sand > 52 && silt + 2 * clay >= 30) || (clay < 7 && silt < 50 && silt + 2 * clay >= 30)) return T('Лёгкий суглинок (Sandy loam)', 'Тёплая, быстро прогреваемая почва с умеренной влагоёмкостью.');
    if (clay >= 7 && clay < 27 && silt >= 28 && silt < 50 && sand <= 52) return T('Суглинок (Loam)', 'Идеальный баланс песка, ила и глины для лесной растительности.');
    if ((silt >= 50 && clay >= 12 && clay < 27) || (silt >= 50 && silt < 80 && clay < 12)) return T('Пылеватый суглинок (Silt loam)', 'Мягкая, влагоёмкая, легко заплывает и размывается.');
    if (silt >= 80 && clay < 12) return T('Пылеватая почва (Silt)', 'Очень мягкая, легко размываемая почва речных долин.');
    if (clay >= 20 && clay < 35 && silt < 28 && sand > 45) return T('Песчанистый тяжёлый суглинок', 'Сбалансированная почва со стабильным водным режимом.');
    if (clay >= 27 && clay < 40 && sand > 20 && sand <= 45) return T('Тяжёлый суглинок (Clay loam)', 'Влагоёмкая и богатая минералами, но медленно дренируется.');
    if (clay >= 27 && clay < 40 && sand <= 20) return T('Пылеватый тяжёлый суглинок', 'Влагоёмкая пойменная почва.');
    if (clay >= 35 && sand > 45) return T('Песчанистая глина (Sandy clay)', 'Плотная, но с песчаной фракцией.');
    if (clay >= 40 && silt >= 40) return T('Пылеватая глина (Silty clay)', 'Холодная, вязкая и липкая.');
    if (clay >= 40) return T('Тяжёлая глина (Clay)', 'Плотная, холодная, задерживает воду, трескается при высыхании.');
    return T('Смешанный суглинок', 'Умеренно лёгкий механический состав с хорошей аэрацией.');
  }

  function interpretPh(ph) {
    if (ph < 4.5) return { tag: 'Экстремально кислая', color: '#dc2626', note: 'Угнетает большинство деревьев, кроме сосны и берёзы. Рай для сфагнума, вереска и черники.' };
    if (ph < 5.2) return { tag: 'Сильнокислая', color: '#ea580c', note: 'Оптимум для хвойников, боровиков, польских грибов и брусники.' };
    if (ph < 6.0) return { tag: 'Слабокислая', color: '#eab308', note: 'Типична для смешанных лесов, ельников, черничников и подосиновиков.' };
    if (ph <= 7.2) return { tag: 'Нейтральная', color: '#16a34a', note: 'Идеал для широколиственных дубрав, сморчков, зонтиков и богатого подлеска.' };
    if (ph <= 8.2) return { tag: 'Слабощелочная', color: '#0284c7', note: 'Карбонатная почва. Любима орхидеями, ясенем и шампиньонами.' };
    return { tag: 'Сильнощелочная', color: '#7c3aed', note: 'Избыток свободной извести или солей.' };
  }

  function interpretHumus(socGkg) {
    const humusPct = Math.round(socGkg / 10 * 1.724 * 10) / 10;
    if (humusPct < 1.5) return { humusPct, level: 'Бедная гумусом' };
    if (humusPct < 3.5) return { humusPct, level: 'Умеренный гумус' };
    if (humusPct < 7) return { humusPct, level: 'Богатая гумусом' };
    return { humusPct, level: 'Торфянистая / органогенная' };
  }

  function interpretCN(cn) {
    if (cn == null) return { level: 'нет данных', note: '' };
    if (cn < 10) return { level: 'очень узкое', note: 'Быстрая минерализация, много азота: нитрофилы (крапива, малина), шампиньоны и дождевики.' };
    if (cn < 15) return { level: 'узкое (мягкий гумус, mull)', note: 'Плодородный быстро разлагаемый опад: дубравы, зонтики, сморчки.' };
    if (cn < 25) return { level: 'среднее (moder)', note: 'Типичный лесной гумус: смешанные и хвойные леса, большая часть съедобной микоризы.' };
    return { level: 'широкое (сырой гумус, mor)', note: 'Кислый грубый гумус: вереск, брусника, сфагнум; микоризные грибы доминируют над сапротрофами.' };
  }

  function interpretNitrogen(n) {
    if (n < 1.0) return { level: 'Низкий (олиготрофный)', color: '#f59e0b' };
    if (n <= 2.5) return { level: 'Средний (мезотрофный)', color: '#10b981' };
    return { level: 'Высокий (эутрофный)', color: '#3b82f6' };
  }

  function interpretCec(v) {
    if (v < 10) return 'Низкая буферность: лёгкие пески быстро теряют соли с осадками.';
    if (v <= 25) return 'Средняя: хороший запас обменного Ca, K и Mg.';
    return 'Высокая: глинистые или гумусные почвы с большой поглотительной способностью.';
  }

  function interpretStoniness(p) {
    if (p < 5) return 'Бескаменистая';
    if (p < 15) return 'Слабокаменистая';
    if (p < 35) return 'Среднекаменистая';
    return 'Сильнокаменистая / скальная';
  }

  function assessMoisture(hydro, agro) {
    const m = agro.m39 != null ? agro.m39 : agro.m0;
    const sat = (m - hydro.pwp) / Math.max(0.04, hydro.fc - hydro.pwp);
    let status = 'moderate', title = 'Умеренная влажность', icon = '💧', badgeClass = 'moist-moderate';
    if (sat >= 1.12 || agro.waterBalance > 20) { status = 'wet'; title = 'Сырая / промоченная'; icon = '🌧️'; badgeClass = 'moist-wet'; }
    else if (sat < 0.5 || (agro.waterBalance < -15 && sat < 0.8)) { status = 'dry'; title = 'Сухая / пересохшая'; icon = '☀️'; badgeClass = 'moist-dry'; }
    const desc = `За 7 дн: осадки ${agro.rain7} мм, испарение ${agro.et7} мм (баланс ${sgn(agro.waterBalance)} мм). Заполнение почвенного резервуара ≈ ${Math.round(clamp(sat, 0, 1.6) * 100)}% от полевой влагоёмкости.`;
    return { status, title, icon, badgeClass, sat: clamp(sat, 0, 2), desc };
  }

  function estimateWetness(soil, terrain, moist, lc) {
    const org = soil.orgIndex != null ? soil.orgIndex : 0;
    const texK = 1 - 0.6 * org; // у органогенных почв «текстура» SoilGrids — это текстура подстилающей породы

    let w = 0.40
      + texK * 0.30 * clamp((soil.clay - 18) / 25, -0.5, 1)
      - texK * 0.35 * clamp((soil.sand - 35) / 45, -0.5, 1)
      + 0.30 * org;

    if (terrain) {
      if (terrain.slopeDeg > 3.0) w -= clamp((terrain.slopeDeg - 2) * 0.06, 0, 0.35);
      if (terrain.isDepression) w += 0.25;
      if (terrain.isValleyBottom) w += 0.20;
      if (terrain.isRidge) w -= 0.20;
      if (terrain.rel300 > 2.0) w -= 0.15;
      if (terrain.isFlat) w += 0.05;
    }

    // Покров OSM — самый прямой признак переувлажнения / сухости
    if (lc && lc.ok) {
      if (lc.water) w += 0.35;
      if (lc.nearWaterway && lc.nearWaterway.distM <= 120) w += 0.15;
      if (lc.wetland === 'bog') w += 0.45;
      else if (lc.wetland) w += 0.35;
      if (lc.irrigated) w += 0.15;
      if (lc.peatWorks) w += 0.15;
      if (lc.quarry === 'sand' || lc.quarry === 'gravel' || lc.sand) w -= 0.25;
      if (lc.heath) w -= 0.10;
      if (lc.rock || lc.scree) w -= 0.25;
    }

    if (moist) w += clamp((moist.sat - 0.9) * 0.15, -0.1, 0.15);
    return clamp(w, 0.05, 0.98);
  }

  // Идентификаторы по типам, чтобы правила ниже читались проще
  const WETLAND_IDS = ['acid_wet_peat', 'pine_sphagnum', 'alder_fen'];
  const DRY_FOREST_IDS = ['acid_sand_dry', 'pine_loam_mixed', 'acid_loam_mesic', 'neutral_rich_loam', 'rocky_slope', 'alkaline_limestone'];
  const CLOSED_FOREST_IDS = ['pine_loam_mixed', 'acid_loam_mesic', 'neutral_rich_loam', 'pine_sphagnum', 'alder_fen'];

  // Поправка к «расстоянию» биотопа по данным о покрове. Отрицательная = усиливает биотоп.
  function landcoverDelta(id, lc, soil) {
    if (!lc || !lc.ok || !lc.hasAny) return 0;
    let d = 0;
    const wl = lc.wetland;
    const glc = lc.glc;
    const cn = lc.canopy;
    const maxM = cn && cn.maxM != null ? cn.maxM : 0;
    const isNoTrees = !!(lc.openClearing || (!lc.forest && cn && cn.coverPct < 10 && (cn.meanM == null || cn.meanM < 2.0)));
    const isCompletelyOpen = isNoTrees && (!cn || maxM < 2.5);
    const conifer = lc.forest && !isNoTrees && lc.leaf === 'needleleaved';
    const isPeatLike = soil.ph < 5.5;
    const isYoungOrShrub = !!(lc.shrub || (cn && cn.coverPct >= 15 && cn.meanM >= 2.0 && cn.meanM < 7.0));
    const isTallForest = !!(cn && cn.coverPct >= 30 && cn.meanM >= 8.0);
    const isOpenArea = !!(isNoTrees || (!lc.forest && (lc.sparse || lc.grass || lc.farm || lc.heath || lc.sand)));

    // — Болота —
    if (wl) {
      if (id === 'acid_wet_peat') {
        if (wl === 'bog' || wl === 'marsh') d -= conifer ? 8 : 14;
        else if (wl === 'wetland') d -= 8 + (isPeatLike ? 3 : 0);
        else d += isPeatLike ? -2 : 3;
        if (isOpenArea) d -= 3;
      } else if (id === 'pine_sphagnum') {
        if (isCompletelyOpen) d += 10;
        else if (wl === 'bog' || wl === 'swamp') d -= conifer ? 15 : 5;
        else if (wl === 'wetland') d -= conifer ? 9 : 5;
        else d -= conifer ? 2 : 0;
      } else if (id === 'alder_fen') {
        if (isCompletelyOpen && wl === 'bog') d += 10;
        else if (wl === 'bog') d += 8;
        else if (wl === 'wetland' || wl === 'swamp') d -= 7 + (isPeatLike ? -3 : 4);
        else d -= 12;
      } else if (id === 'peat_cutting') {
        d += 2;
      } else if (id === 'heavy_clay_wet') {
        d -= (wl === 'bog' ? 0 : (wl === 'flooded' ? 8 : 3));
      } else if (DRY_FOREST_IDS.includes(id) || id === 'meadow_chernozem' || id === 'cropland_field' || id === 'sand_quarry') {
        d += 10;
      }
    } else if (WETLAND_IDS.includes(id)) {
      d += 4;
    }

    if (lc.water || (lc.nearWaterway && lc.nearWaterway.distM <= 90)) {
      if (id === 'heavy_clay_wet' || id === 'alder_fen') d -= 6;
      if (id === 'acid_sand_dry' || id === 'rocky_slope') d += 7;
    }

    // — Штраф лесным биотопам, если покров открытый / без древостоя —
    if (isOpenArea && !lc.forest && !wl) {
      if (CLOSED_FOREST_IDS.includes(id)) {
        d += isCompletelyOpen ? 18 : 10;
      } else if (id === 'acid_sand_dry') {
        d += (lc.heath || lc.sand || soil.sand >= 60) ? 2 : 16;
      } else if (id === 'heavy_clay_wet' && isCompletelyOpen && !lc.water && !lc.nearWaterway) {
        d += 10;
      }
    }

    // — Торфоразработки и карьеры —
    if (id === 'peat_cutting') {
      if (lc.peatWorks || lc.quarry === 'peat') d -= 20;
      else if (!wl) d += 30;
    } else if (lc.peatWorks || lc.quarry === 'peat') {
      d += 4;
    }

    if (id === 'sand_quarry') {
      const sandQ = lc.quarry === 'sand' || lc.quarry === 'gravel';
      const anyQ = sandQ || lc.quarry === 'unknown';
      if (sandQ || (lc.sand && !glc)) d -= lc.forest ? 18 : 26;
      else if (anyQ) d -= lc.forest ? 12 : 18;
      else if (!wl && !lc.peatWorks) d += 30;
    } else if (lc.quarry === 'sand' || lc.quarry === 'gravel' || lc.sand) {
      if (id === 'acid_sand_dry') d -= lc.forest ? 10 : 5;
      else if (id === 'pine_loam_mixed') d -= 2;
      else if (id === 'acid_loam_mesic' || id === 'neutral_rich_loam') d += 3;
    }

    // — Лес и его порода (OSM + GLC_FCS30D) —
    if (lc.forest && !isNoTrees && !wl) {
      if (lc.leaf === 'needleleaved') {
        if (id === 'pine_loam_mixed') d -= 5;
        if (id === 'acid_sand_dry') d -= (glc && glc.closure === 'open') ? 5 : 3;
        if (id === 'acid_loam_mesic') d -= 3;
        if (id === 'neutral_rich_loam') d += 5;
      } else if (lc.leaf === 'broadleaved') {
        if (id === 'neutral_rich_loam') d -= 6;
        if (id === 'acid_loam_mesic') d += 2;
        if (id === 'acid_sand_dry') d += 6;
        if (id === 'pine_loam_mixed') d += 4;
      } else if (lc.leaf === 'mixed') {
        if (id === 'acid_loam_mesic') d -= 4;
        if (id === 'pine_loam_mixed') d -= 3;
      }
      if (isTallForest && (id === 'cropland_field' || id === 'meadow_chernozem')) d += 12;
    }

    // — Кустарники и молодой подрост (2–7 м) —
    if (id === 'shrub_edge') {
      if (isYoungOrShrub && !wl) d -= 11;
      else if (isTallForest || isCompletelyOpen) d += 7;
      else if (lc.sparse && lc.forestEdge) d -= 2;
      else d += 4;
    }

    // — Пашни и сады (Cropland / Farmland) —
    if (id === 'cropland_field') {
      if (lc.farm && !isTallForest && !wl) d -= 14;
      else if (lc.sparse && !lc.forest && !wl && soil.ph >= 5.5 && soil.sand < 60 && soil.cfvo < 15) d -= 4;
      else if (lc.forest || wl || !lc.farm) d += 14;
    } else if (lc.farm && !lc.forest && !wl) {
      if (id === 'meadow_chernozem') d -= 3;
      else if (DRY_FOREST_IDS.includes(id)) d += 8;
    }

    // — Лугостепь, травяной покров и открытая разреженная растительность —
    if (id === 'meadow_chernozem') {
      if (lc.grass && !lc.farm && !lc.forest && !wl) d -= 12;
      else if ((lc.sparse || isOpenArea) && !lc.forest && !lc.farm && !wl && !lc.quarry) {
        d -= (soil.sand < 65 && soil.cfvo < 15) ? 10 : 4;
      }
    } else if (lc.grass && !lc.farm && !lc.forest && !wl && DRY_FOREST_IDS.includes(id)) {
      d += 6;
    }

    // — Лишайники / верещатники (Беломошник) —
    if (lc.heath) {
      if (id === 'acid_sand_dry') d -= 8;
      if (glc && glc.code === 140 && soil.ph < 5.0 && id === 'acid_wet_peat') d -= 4;
    }

    if ((lc.rock || lc.scree) && id === 'rocky_slope') d -= 10;
    if (isOpenArea && soil.ph >= 7.3 && id === 'alkaline_limestone') d -= 5;

    return d;
  }

  // Климатико-ботаническая зона: ель и болота реже на юге, дубравы и лугостепь — на юго-востоке
  function zoneDelta(id, lat, lon) {
    if (lat == null) return 0;
    let d = 0;
    if (lat < 54.0) {
      if (id === 'acid_loam_mesic') d += 4;
      if (id === 'acid_wet_peat' || id === 'pine_sphagnum') d += 4;
      if (id === 'neutral_rich_loam') d -= 2;
    }
    if (lat < 54.0 && lon > 45) {
      if (id === 'meadow_chernozem') d -= 2;
      if (id === 'neutral_rich_loam') d -= 1;
    }
    if (lat > 58.0 && id === 'neutral_rich_loam') d += 3;
    if (lat > 56.5 && id === 'meadow_chernozem') d += 3;
    return d;
  }

  function matchBiotopes(soil, terrain, moist, lat, lon, lc) {
    const hasLC = !!(lc && lc.ok && lc.hasAny);
    const wet = estimateWetness(soil, terrain, moist, lc);
    const org = soil.orgIndex != null ? soil.orgIndex : 0;
    const texK = 1 - 0.6 * org;

    const isSandy = soil.sand >= 45;
    const isVerySandy = soil.sand >= 65;
    const steep = terrain && terrain.slopeDeg >= 6.0;
    const wetLC = !!(lc && lc.wetland);
    const forestPlausible = !hasLC || lc.forest || (!lc.openClearing && !lc.grass && !lc.farm && !lc.sparse && !lc.urban);

    // Гидрологическое подтверждение болота по рельефу (если OSM молчит)
    const terrainWetEv = terrain && (terrain.isDepression || terrain.isValleyBottom || (terrain.isFlat && terrain.wetness >= 0.6));

    const x = {
      ph: soil.ph,
      sand: soil.sand,
      clay: soil.clay,
      soc: soil.socRoot,
      cn: soil.cn != null ? soil.cn : 18,
      wet,
      cfvo: soil.cfvo
    };

    // [вес, масштаб]. Вес текстуры снижается на органогенных почвах, SOC по SoilGrids малоинформативен
    const W = {
      ph: [2.0, 0.9],
      sand: [2.2 * texK, 20],
      clay: [1.8 * texK, 12],
      soc: [0.5, 70],
      cn: [0.5, 10],
      wet: [2.5, 0.25],
      cfvo: [0.8, 15]
    };

    const list = BIOTOPES.map(b => {
      let d2 = 0;
      Object.keys(W).forEach(k => {
        const t = (x[k] - b.profile[k]) / W[k][1];
        d2 += W[k][0] * t * t;
      });

      // ЭКОЛОГИЧЕСКИЕ БАРЬЕРЫ ПО РЕЛЬЕФУ И СОСТАВУ
      if (WETLAND_IDS.includes(b.id)) {
        if (!wetLC) {
          // Без подтверждения из OSM нужна хотя бы форма рельефа + органика
          if (terrainWetEv && org >= 0.5) d2 += 4;
          else d2 += 10;
          if (steep) d2 += 25;
        }
        if (isSandy && b.id === 'alder_fen') d2 += 10;
        if (isVerySandy && !wetLC) d2 += 10;
      } else if (b.id === 'heavy_clay_wet') {
        if (isSandy) d2 += 30;
        if (!terrainWetEv && !wetLC) d2 += 6;
      } else if (wetLC && wet > 0.8 && !['peat_cutting', 'meadow_chernozem'].includes(b.id)) {
        d2 += 6;
      }

      // Песчаные боры (не усиливаем на безлесных полях/лугах без верещатника и открытого песка)
      if (isSandy && (forestPlausible || (b.id === 'acid_sand_dry' && (lc.heath || lc.sand)))) {
        if (b.id === 'acid_sand_dry' || b.id === 'pine_loam_mixed') d2 *= 0.55;
        if (isVerySandy && b.id === 'acid_sand_dry') d2 *= 0.6;
      }

      // Каменистый склон / горы
      if (steep || soil.cfvo >= 14) {
        if (b.id === 'rocky_slope') d2 *= 0.35;
        if (b.id === 'alkaline_limestone' && soil.ph >= 6.0) d2 *= 0.4;
      }

      // Умеренные лесные суглинки — только когда покров не исключает лес
      if (forestPlausible && !isSandy && org < 0.8 && soil.clay >= 18 && soil.clay <= 35) {
        if (soil.ph < 5.8 && b.id === 'acid_loam_mesic') d2 *= 0.55;
        if (soil.ph >= 5.8 && b.id === 'neutral_rich_loam') d2 *= 0.55;
      }

      // Выработки без подтверждения картой не выдумываем
      if (!hasLC && (b.id === 'peat_cutting' || b.id === 'sand_quarry' || b.id === 'cropland_field')) d2 += 30;

      // Данные о покрове + зональность
      d2 += landcoverDelta(b.id, lc, soil) + zoneDelta(b.id, lat, lon);

      const dFit = Math.max(0, d2);
      return { biotope: b, d2, fit: Math.exp(-0.10 * dFit) };
    });

    // Softmax по расстоянию (с учётом отрицательных значений: сдвигаем минимум в 0)
    const minD = Math.min(...list.map(m => m.d2));
    const sumL = list.reduce((s, m) => s + Math.exp(-0.15 * (m.d2 - minD)), 0);
    list.forEach(m => {
      m.prob = Math.exp(-0.15 * (m.d2 - minD)) / sumL;
      m.similarity = Math.round(clamp((m.fit * 0.6 + m.prob * 0.4) * 100, 10, 98));
    });

    list.sort((a, b) => a.d2 - b.d2);
    list.wet = wet;
    list.hasLC = hasLC;
    const lcEvidence = (lc && lc.sources && lc.sources.length) ? lc.sources.join(' + ') : (hasLC ? 'карта' : null);
    list.evidence = ['SoilGrids', terrain ? 'рельеф' : null, moist ? 'влажность' : null, lcEvidence].filter(Boolean);
    // Уверенность: доля топ-1 в распределении, штраф за отсутствие подтверждения из карты
    list.confidence = Math.round(clamp(list[0].prob * 100 * (hasLC ? 1 : 0.8), 5, 95));
    return list;
  }




  function computeFungalIndex(soil, agro, terrain, moist, month, lc) {
    if (!agro) return { score: 50, phase: 'Нет метеоданных', color: '#94a3b8', detail: 'Прогноз влажности недоступен.', window: '', factors: [], shock: false };

    const t6 = agro.soilT6;
    const tempF = t6 < 2 ? 0 : t6 < 6 ? lerp(t6, 2, 6, 0, 0.45) : t6 < 10 ? lerp(t6, 6, 10, 0.45, 1) : t6 <= 17 ? 1 :
      t6 <= 22 ? lerp(t6, 17, 22, 1, 0.55) : t6 <= 27 ? lerp(t6, 22, 27, 0.55, 0.15) : 0.05;

    const sat = moist.sat;
    let satF = sat < 0.4 ? 0.1 : sat < 0.9 ? lerp(sat, 0.4, 0.9, 0.1, 1) : sat <= 1.2 ? 1 : lerp(sat, 1.2, 1.6, 1, 0.55);
    if (soil.clay >= 32 && sat > 1.3) satF *= 0.85;
    const sandy = soil.sand >= 55;
    const rainF = sandy
      ? clamp(agro.rain7 / 20, 0, 1) * 0.6 + clamp(agro.rain14 / 35, 0, 1) * 0.4
      : clamp(agro.rain14 / 35, 0, 1) * 0.7 + clamp(agro.rain7 / 15, 0, 1) * 0.3;
    let moistF = 0.55 * satF + 0.45 * rainF;

    let tF = tempF;
    if (terrain) {
      const a = terrain.aspectDeg;
      if (a != null) {
        if (a >= 135 && a <= 225 && t6 > 17 && moistF < 0.7) moistF -= 0.12;
        if ((a >= 315 || a <= 45) && t6 > 17) moistF += 0.1;
        if (a >= 112 && a <= 248 && t6 < 10 && month >= 3 && month <= 5) tF = Math.min(1, tF + 0.1);
      }
      if (terrain.wetness > 0.65 && moistF < 0.6) moistF += 0.1;
      if (terrain.wetness < 0.35 && moistF < 0.6) moistF -= 0.08;
    }
    if (lc && lc.canopy) {
      const cn = lc.canopy;
      if (cn.coverPct >= 50 && cn.meanM >= 13) {
        // Спелый сомкнутый лес удерживает росу и влагу под пологом в сухую погоду
        if (moistF < 0.72) moistF += 0.07;
      } else if (cn.coverPct >= 10 && cn.coverPct <= 45 && cn.meanM >= 2 && cn.meanM <= 9) {
        // Редколесье/молодняк быстрее прогревается весной, но быстрее сохнет в жару
        if (month >= 3 && month <= 5 && t6 < 11) tF = Math.min(1, tF + 0.08);
        if (t6 > 19 && moistF < 0.65) moistF -= 0.06;
      } else if (cn.coverPct < 10 && (cn.meanM == null || cn.meanM < 2)) {
        // Открытый участок без полога: быстрее прогревается весной, но сильнее выдувается и сохнет
        if (month >= 3 && month <= 5 && t6 < 11) tF = Math.min(1, tF + 0.08);
        if (moistF < 0.75) moistF -= 0.10;
      }
    }
    if (lc && lc.sparse && !lc.forest && moistF < 0.75) {
      moistF -= 0.06;
    }
    moistF = clamp(moistF, 0, 1);

    const frostF = agro.tmin3 < -4 ? 0.25 : agro.tmin3 < -1.5 ? 0.55 : agro.tmin3 < 0 ? 0.8 : 1;
    const prior = SEASON_PRIOR[month] != null ? SEASON_PRIOR[month] : 0.5;

    let score = Math.round(100 * tF * moistF * frostF * (0.45 + 0.55 * prior));
    if (agro.shock && score >= 35) score = Math.min(99, score + 12);
    score = clamp(score, 0, 99);

    const ago = agro.lastBigRainAgo;
    let win;
    if (t6 < 4) win = 'Почва слишком холодная: плодоношение практически остановлено до потепления.';
    else if (agro.rain14 < 12) win = 'Влаги мало: нужно ≥ 20–25 мм за 10 дней, после этого первые плодовые тела через 6–12 дней.';
    else if (ago != null && ago <= 3 && tF >= 0.6) win = `Недавний значимый дождь (${ago} дн. назад): основная волна ожидается через ~${Math.max(2, 7 - ago)}–${Math.max(4, 12 - ago)} дн.`;
    else if (ago != null && ago <= 12 && tF >= 0.6) win = 'Окно максимума: 4–12 дней после основного дождя — самое время идти.';
    else if (ago == null && agro.rain14 >= 20) win = 'Влага накоплена, но свежих ливней нет: слой доживает, ищите в тенистых и влажных местах.';
    else win = 'Условия переменные: ориентируйтесь на ближайшие осадки и ночные температуры.';
    if (agro.fcRain >= 10 && t6 >= 6) win += ` Прогноз: ещё ${agro.fcRain} мм в ближайшие 2 суток, что поддержит слой.`;

    let phase, color, detail;
    if (t6 < 2) { phase = 'Анабиоз (почва мёрзлая)'; color = '#38bdf8'; detail = 'Температура почвы около 0 °C. Мицелий шляпочных грибов в покое.'; }
    else if (frostF < 0.6 && (month >= 9 || month <= 4)) { phase = 'Заморозки прервали плодоношение'; color = '#6366f1'; detail = `Минимум воздуха за 3 дня ${sgn(agro.tmin3)}°C: молодые плодовые тела повреждены.`; }
    else if (moist.status === 'dry' || moistF < 0.3) { phase = 'Засушливая пауза'; color = '#f97316'; detail = sandy ? 'Песок пересох. Шляпочные грибы возможны только в сырых понижениях и у болот.' : 'Дефицит влаги тормозит развитие плодовых тел.'; }
    else if (agro.shock && score >= 60) { phase = '⚡ Импульс после термошока'; color = '#16a34a'; detail = 'Резкий перепад температур после обильного дождя. Классический пусковой триггер выхода белых, подосиновиков и рыжиков.'; }
    else if (score >= 70) { phase = '🔥 Мощный оптимум слоя'; color = '#16a34a'; detail = sandy ? 'Идеальный баланс тепла и влаги в бору: слой боровиков и маслят в разгаре.' : 'Тёплая влажная почва, активный рост белых, подосиновиков и груздей.'; }
    else if (score >= 45) { phase = 'Благоприятные условия'; color = '#10b981'; detail = 'Условия подходят для стабильного плодоношения основных сезонных видов.'; }
    else if (score >= 20) { phase = 'Слабая активность'; color = '#eab308'; detail = tF < 0.6 ? 'Сдерживающий фактор: холодная почва.' : 'Сдерживающий фактор: недостаточное увлажнение подстилки.'; }
    else { phase = 'Низкая активность'; color = '#94a3b8'; detail = 'Одновременно не хватает тепла или влаги.'; }

    return {
      score, phase, color, detail, window: win, shock: agro.shock,
      factors: [
        { label: '🌡️ Температура почвы (6 см)', val: tF, text: `${sgn(agro.soilT6)}°C` },
        { label: '💧 Влажность подстилки', val: moistF, text: `${Math.round(clamp(sat, 0, 2) * 100)}% ПВ` },
        { label: '🌧️ Осадки 14 дн (с лагом)', val: rainF, text: `${agro.rain14} мм` },
        { label: '❄️ Отсутствие заморозков', val: frostF, text: `Tmin ${sgn(agro.tmin3)}°C` }
      ]
    };
  }

  function summarizeLandCover(lc) {
    if (!lc || !lc.hasAny) return '';
    const parts = [];
    if (lc.glc) parts.push(lc.glc.nameRu.split(' (')[0]);
    if (lc.canopy) {
      const cn = lc.canopy;
      if (lc.openClearing) {
        parts.push(`кроны ${cn.heightM} м (${cn.coverPct}%${lc.forestEdge ? `, рядом до ${cn.maxM} м` : ''})`);
      } else {
        parts.push(`кроны ${cn.meanM ?? cn.heightM} м (${cn.coverPct}%)`);
      }
    }
    if (!lc.glc && lc.tags && lc.tags.length) parts.push(lc.tags.slice(0, 2).join(', '));
    return parts.join(' · ');
  }

  function whereToGo(c) {
    const { moist, agro, terrain, fungal, lc } = c;
    const tips = [];
    const cold = agro && agro.soilT6 < 7;
    if (!agro) return 'Метеоданных нет: ориентируйтесь на тип биотопа и рельеф.';
    if (fungal.score < 15 && agro.soilT6 < 3) return 'В ближайшие дни массового плодоношения не ждите: ищите только зимующие виды на валежнике.';

    if (lc && lc.openClearing && !lc.forest && !lc.wetland) {
      if (lc.forestEdge && lc.canopy) {
        tips.push(`в самой точке крон нет (${lc.canopy.heightM} м), но в пределах 50 м есть деревья до ${lc.canopy.maxM} м — проверяйте опушки и кромку леса`);
      } else {
        tips.push('в точке открытый участок без древостоя — микоризных лесных грибов здесь не будет, актуальны луговые/полевые виды либо смещение к ближайшим посадкам');
      }
    } else if (moist.status === 'dry') {
      if (lc && lc.canopy && lc.canopy.coverPct >= 60) {
        tips.push(`под плотным пологом (сомкнутость ${lc.canopy.coverPct}%), в понижениях и на северных склонах влага держится дольше`);
      } else {
        tips.push('ищите в понижениях, у окраин болот, в тени северных склонов и под густым хвойным подростом');
      }
      if (terrain && terrain.lowestDir != null) tips.push(`ближайшее понижение — на ${bearingName(terrain.lowestDir)} (~${terrain.lowestDist} м)`);
    } else if (moist.status === 'wet') {
      tips.push('смотрите на повышениях, опушках, гривах и склонах южной экспозиции');
      if (c.soil.clay >= 32) tips.push('избегайте глинистых колей и низин');
    } else {
      tips.push('оптимальны переходные зоны: склоны, опушки, края вырубок и просек с мхом');
    }

    if (lc && lc.urban) tips.push('участок в зоне застройки: учитывайте нарушение почвенного слоя');
    if (cold) tips.push('в холодную погоду лучше прогреваемые южные и юго-восточные склоны и песчаные гривы');
    return tips.join('; ') + '.';
  }

  function buildInsights(c) {
    const { soil, agro, terrain, moist, biotope, fungal, tex, lc } = c;
    const ph = interpretPh(soil.ph);
    const cn = interpretCN(soil.cn);
    const out = [];
    const lcSummary = summarizeLandCover(lc);

    if (lc && lc.hasAny) {
      const parts = [];
      if (lc.glc) parts.push(`GLC 30м: ${esc(lc.glc.nameRu)}`);
      if (lc.canopy) parts.push(`кроны 1м: ${lc.canopy.heightM} м (сомкнутость ${lc.canopy.coverPct}%${lc.forestEdge ? `, до ${lc.canopy.maxM} м в 50 м` : ''})`);
      if (lc.tags && lc.tags.length) parts.push(`OSM: ${lc.tags.slice(0, 4).map(esc).join(', ')}`);
      if (lc.parkName) parts.push(`ООПТ: ${esc(lc.parkName)}`);
      out.push(`🛰️ Покров (${esc((lc.sources || []).join(', '))}): ${parts.join(' · ')}.`);
    } else {
      out.push(`⚠️ Нет данных о покрове: SoilGrids (250 м) почти одинаков для леса, болота и выработки, поэтому тип местности определён с меньшей уверенностью.`);
    }
    if (lc && lc.urban) {
      out.push(`🏙️ Антропогенная / застроенная зона (OSM/GLC) — верхний горизонт почвы может быть нарушен.`);
    }
    if (lc && lc.nearRoad && (lc.farm || lc.urban)) {
      out.push(`⚠️ Рядом дорога / пашня — при сборе грибов проверяйте отступ от проезжей части и обработанных полей.`);
    }
    out.push(`🧭 ${lcSummary ? `${esc(lcSummary)} + ` : ''}pH ${soil.ph.toFixed(1)} (${ph.tag.toLowerCase()}) + ${tex.name.split(' (')[0].toLowerCase()} → биотоп <b>«${esc(biotope.title.split(' / ')[0])}»</b>.`);
    out.push(`💧 ${soil.hydro.drainage.label}: Ksat ≈ ${soil.hydro.ks} мм/ч, общая пористость ${Math.round(soil.hydro.thetaS * 100)}%, доступная влага ${Math.round(soil.hydro.awc * 100)}%.`);

    // Диагностика подзолистого горизонта
    if (soil.clayDiff >= 8 && soil.phDiff >= 0.4) {
      out.push(`🔍 <b>Профиль оподзолен:</b> на глубине 15–30 см содержание глины выше на +${soil.clayDiff}%, а pH на +${soil.phDiff}. Это удерживает влагу в нижнем горизонте даже при сухом верхе.`);
    }

    // Оценка плотности и аэрации
    if (soil.bdod >= 1.5) {
      out.push(`⚠️ Плотность почвы высокая (${soil.bdod} г/см³): аэрация затруднена, мицелий концентрируется строго в верхних 3–5 см подстилки.`);
    }

    if (soil.cn != null) out.push(`🧬 C:N ${soil.cnEstimated ? '≈' : '='} ${soil.cn}${soil.cnEstimated ? ' (оценка: азот SoilGrids в органике завышен)' : ''} (${cn.level}). ${cn.note}`);
    if (agro) {
      out.push(`🍄 Почва на 6 см ${sgn(agro.soilT6)}°C, осадки за 14 дн ${agro.rain14} мм → <b>${esc(fungal.phase)}</b> (${fungal.score}%).`);
    }
    if (terrain) {
      let t = `${terrain.icon} ${terrain.aspectName}, уклон ${terrain.slopeDeg}°`;
      if (terrain.isDepression) t += '; котловина — собирает воду и холодный воздух.';
      else if (terrain.isValleyBottom) t += '; дно лощины: влага держится дольше, но сыро.';
      else if (terrain.isRidge) t += '; гребень: сухо и ветрено.';
      out.push(t);
    }
    out.push(`🧭 <b>Куда идти:</b> ${whereToGo(c)}`);
    return out;
  }

  function renderClimateChart(agro) {
    const s = agro && agro.series;
    if (!s || s.dates.length < 4) return '';
    const n = s.dates.length, w = 420, h = 130, pL = 28, pR = 26, pT = 10, pB = 22;
    const pw = w - pL - pR, ph = h - pT - pB, bw = pw / n;
    const maxP = Math.max(10, ...s.precip);
    const tAll = [...s.tmax, ...s.tmin].filter(v => v != null);
    const tLo = Math.min(...tAll, 0) - 1, tHi = Math.max(...tAll, 5) + 1;
    const yT = v => pT + ph - ((v - tLo) / (tHi - tLo)) * ph;
    const yP = v => pT + ph - (v / maxP) * ph;
    const cx = i => pL + i * bw + bw / 2;

    const bars = s.precip.map((v, i) => {
      if (!v) return '';
      const col = i < s.todayI ? '#0284c7' : (i === s.todayI ? '#0ea5e9' : '#7dd3fc');
      return `<rect x="${(pL + i * bw + 1).toFixed(1)}" y="${yP(v).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${(pT + ph - yP(v)).toFixed(1)}" fill="${col}" opacity="0.85"><title>${s.dates[i]}: ${v.toFixed(1)} мм</title></rect>`;
    }).join('');
    const line = (arr, col) => {
      const pts = arr.map((v, i) => (v == null ? null : `${cx(i).toFixed(1)},${yT(v).toFixed(1)}`)).filter(Boolean).join(' ');
      return `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.8"/>`;
    };
    const labels = s.dates.map((d, i) => (i % 3 === 0 || i === s.todayI) ? `<text x="${cx(i).toFixed(1)}" y="${h - 7}" font-size="8.5" text-anchor="middle">${d.slice(8, 10)}.${d.slice(5, 7)}</text>` : '').join('');
    const zeroY = (tLo < 0 && tHi > 0) ? `<line x1="${pL}" y1="${yT(0).toFixed(1)}" x2="${w - pR}" y2="${yT(0).toFixed(1)}" stroke="#6366f1" stroke-dasharray="2,3" opacity="0.6"/><text x="${w - pR + 3}" y="${(yT(0) + 3).toFixed(1)}" font-size="8.5">0°</text>` : '';
    return `
      <svg viewBox="0 0 ${w} ${h}" class="gx-svg">
        <line x1="${pL}" y1="${pT + ph}" x2="${w - pR}" y2="${pT + ph}" stroke="var(--border)"/>
        ${bars}${zeroY}${line(s.tmax, '#f97316')}${line(s.tmin, '#64748b')}
        <line x1="${cx(s.todayI).toFixed(1)}" y1="${pT}" x2="${cx(s.todayI).toFixed(1)}" y2="${pT + ph}" stroke="var(--accent)" stroke-dasharray="4,3"/>
        <text x="${pL - 4}" y="${pT + 8}" font-size="8.5" text-anchor="end">${Math.round(maxP)} мм</text>
        <text x="${w - pR + 3}" y="${pT + 8}" font-size="8.5">${Math.round(tHi)}°</text>
        ${labels}
      </svg>
      <div class="gx-note" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:2px;">
        <span><b style="color:#0284c7;">▮</b> осадки</span><span><b style="color:#f97316;">—</b> Tmax</span><span><b style="color:#64748b;">—</b> Tmin</span><span>пунктир: сегодня</span>
      </div>`;
  }

  function compassSvg(deg) {
    const arrow = deg == null
      ? '<circle r="4" fill="#16a34a"/>'
      : `<g transform="rotate(${deg})"><path d="M0,-18 L6,5 L0,1 L-6,5 Z" fill="var(--accent)"/></g>`;
    return `<svg width="54" height="54" viewBox="-27 -27 54 54"><circle r="24" fill="none" stroke="var(--border)" stroke-width="2"/><text y="-15" text-anchor="middle" font-size="8" font-weight="700" fill="var(--text-muted)">С</text>${arrow}</svg>`;
  }

  const statBox = (label, value) => `<div class="gx-stat"><small>${label}</small><b>${value}</b></div>`;

  function renderLandCoverCard(lc) {
    if (!lc || (!lc.hasAny && !lc.glc && !lc.canopy && !lc.parkName)) return '';

    const srcBadges = (lc.sources || []).map(s => `<span class="gx-pill" style="font-size:10px;color:var(--text-muted);">${esc(s)}</span>`).join(' ');

    let glcHtml = '';
    if (lc.glc) {
      const g = lc.glc;
      const mosaicHtml = (g.mosaic && g.mosaic.length > 1)
        ? `<div class="gx-note" style="margin-top:4px;display:flex;flex-wrap:wrap;gap:6px;">
            <span>Окрестность ~150 м:</span>
            ${g.mosaic.map(m => `<span style="display:inline-flex;align-items:center;gap:4px;"><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${esc(m.hex)};border:1px solid rgba(0,0,0,.25);"></i>${esc(m.nameRu.split(' (')[0])} <b>${m.pct}%</b></span>`).join('')}
          </div>`
        : '';
      glcHtml = `
        <div style="margin-bottom:8px;">
          <div class="gx-row" style="margin:2px 0;">
            <span class="gx-note">🛰️ GLC_FCS30D (30 м)</span>
            <b style="display:inline-flex;align-items:center;gap:5px;text-align:right;">
              <i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${esc(g.hex)};border:1px solid rgba(0,0,0,.25);flex:none;"></i>
              ${esc(g.nameRu)}
            </b>
          </div>
          ${mosaicHtml}
        </div>`;
    }

    let canopyHtml = '';
    if (lc.canopy) {
      const cn = lc.canopy;
      const canopyTitle = (cn.coverPct < 10 && cn.heightM < 2) ? '🌾 Покров без древостоя (Meta/WRI 1 м)' : '🌲 Древостой (Meta/WRI 1 м)';
      canopyHtml = `
        <div style="margin-bottom:8px;">
          <div class="gx-row"><span class="gx-note">${canopyTitle}</span><b>${esc(cn.stageRu)}</b></div>
          <div class="gx-grid">
            ${statBox('Высота в точке', cn.heightM + ' м')}
            ${statBox('Макс. рядом (50 м)', cn.maxM + ' м')}
            ${statBox('Сомкнутость', cn.coverPct + '%')}
          </div>
          <div class="gx-bar"><i style="width:${cn.coverPct}%;background:#16a34a"></i></div>
        </div>`;
    }

    const extras = [];
    if (lc.parkName) extras.push(`🏞️ <b>ООПТ:</b> ${esc(lc.parkName)}`);
    if (lc.nearWaterway) extras.push(`🌊 <b>Водоток рядом:</b> ${esc(lc.nearWaterway.name || lc.nearWaterway.kind)} (~${lc.nearWaterway.distM} м)`);
    if (lc.nearRoad) extras.push(`🛣️ <b>Дорога</b> в пределах 35 м`);
    if (lc.tags && lc.tags.length) extras.push(`🗺️ <b>Теги OSM:</b> ${lc.tags.map(esc).join(', ')}`);

    return `
      <div class="soil-section-card">
        <div class="soil-section-header"><span>🛰️ Растительность и покров</span><span style="display:flex;gap:4px;flex-wrap:wrap;">${srcBadges}</span></div>
        ${glcHtml}
        ${canopyHtml}
        ${extras.length ? `<div class="gx-note" style="color:var(--text-main);line-height:1.5;">${extras.join('<br>')}</div>` : ''}
      </div>`;
  }

  function renderDiagnosisResult(ctx) {
    const content = document.getElementById('soil-diagnosis-content');
    if (!content) return;
    ensureStyles();

    const { soil, agro, terrain, lc, lat, lon } = ctx;

    const offlineBadges = [];
    if (soil?._fromOffline) {
      const distTxt = soil._offlineDistM >= 500
        ? `, ближайшая точка в ${soil._offlineDistM >= 1000 ? (soil._offlineDistM / 1000).toFixed(1) + ' км' : soil._offlineDistM + ' м'}`
        : '';
      offlineBadges.push(`Почва (SoilGrids${distTxt})`);
    }
    if (terrain?._fromOffline) offlineBadges.push('Рельеф (DEM)');
    if (lc?._fromOffline) offlineBadges.push(`Покров (${(lc._offlineSources || ['OSM/ESA']).join(', ')})`);
    if (agro?._fromOffline) offlineBadges.push('Погода (кэш)');
    const offlineBannerHtml = offlineBadges.length ? `
      <div class="gx-insights" style="margin:0 0 10px; border-color:var(--accent);">
        <div>📦 <b>Офлайн-данные:</b> ${esc(offlineBadges.join(' · '))}</div>
      </div>` : '';

    if (!soil) {
      const terrainOnlyHtml = terrain ? `
        <div class="soil-section-card">
          <div class="soil-section-header"><span>⛰️ Рельеф и микроклимат</span><b style="color:var(--text-main);font-size:13px;">${terrain.elevationM} м</b></div>
          <div class="gx-split">
            <div style="flex:none;text-align:center;">${compassSvg(terrain.aspectDeg)}</div>
            <div>
              <div style="font-weight:700;font-size:13px;color:var(--accent);">${terrain.icon} ${esc(terrain.aspectName)}${terrain.aspectDeg != null ? ` (${terrain.aspectDeg}°)` : ''}</div>
              <div class="gx-note" style="color:var(--text-main);">${esc(terrain.note)}</div>
            </div>
          </div>
          <div class="gx-grid">
            ${statBox('Уклон', terrain.slopeDeg + '°')}
            ${statBox('Окрестность 300 м', sgn(terrain.rel300) + ' м')}
            ${statBox('Над низиной', terrain.hLow + ' м')}
            ${statBox('Увлажнение', Math.round(terrain.wetness * 100) + '%')}
          </div>
        </div>` : '';

      const lcOnlyHtml = renderLandCoverCard(lc);

      const agroOnlyHtml = agro ? `
        <div class="soil-section-card">
          <div class="soil-section-header"><span>🌦️ Метеоусловия (кэш)</span></div>
          <div class="gx-row"><span class="gx-note">🌡️ Почва 0 / 6 см</span><b>${sgn(agro.soilT0)} / ${sgn(agro.soilT6)}°C</b></div>
          <div class="gx-row"><span class="gx-note">🌧️ Осадки 3 / 7 дн</span><b>${agro.rain3} / ${agro.rain7} мм</b></div>
          ${renderClimateChart(agro)}
        </div>` : '';

      content.innerHTML = `
        ${offlineBannerHtml}
        <div class="sheet-empty-state" style="padding:16px 12px; margin-bottom:12px; border:1px solid var(--border); border-radius:12px; background:var(--bg-primary);">
          <div style="font-size:24px; margin-bottom:6px;">🧪⚠️</div>
          <div style="font-weight:700; font-size:14px; color:var(--text-main);">Профиль SoilGrids для этой точки не загружен</div>
          <div class="gx-note" style="margin-top:4px;">
            Включите галочку <b>«Данные почвы SoilGrids»</b> при скачивании в меню «📥 Офлайн-область».
          </div>
        </div>
        ${terrainOnlyHtml}
        ${lcOnlyHtml}
        ${agroOnlyHtml}
        ${renderDebugAccordion()}
        ${renderRawDataAccordion(ctx)}
      `;
      return;
    }
    const month = new Date().getMonth() + 1;
    const seasonKey = seasonOfMonth(month);

    const phI = interpretPh(soil.ph);
    const tex = usdaTexture(soil.sand, soil.clay, soil.silt);
    const humus = interpretHumus(soil.soc);
    const nI = interpretNitrogen(soil.nitrogen);
    const cnI = interpretCN(soil.cn);
    const hydro = soil.hydro;

    const moist = agro ? assessMoisture(hydro, agro) : { status: 'moderate', sat: 0.9, title: 'Нет данных', icon: '❔', badgeClass: 'moist-moderate', desc: 'Метеоданные недоступны.' };
    const matches = matchBiotopes(soil, terrain, agro ? moist : null, lat, lon, lc);
    const top = matches[0];
    const biotope = top.biotope;
    const fungal = computeFungalIndex(soil, agro, terrain, moist, month, lc);
    const insights = buildInsights({ soil, agro, terrain, moist, biotope, fungal, tex, month, lc, matches });

    const lcSummary = summarizeLandCover(lc);
    let contextualTip = biotope.foragingTip;
    if (lc && lc.openClearing && !lc.forest && !lc.wetland) {
      contextualTip += lc.forestEdge
        ? ` В самой точке крон нет (0 м), но в 50 м есть деревья до ${lc.canopy.maxM} м — проверяйте границу с древостоем.`
        : ' В самой точке древесный ярус отсутствует (кроны 0 м), поэтому ориентируйтесь только на открытые виды или соседние лесополосы.';
    }
    if (lc && lc.urban) {
      contextualTip += ' Участок в зоне застройки: учитывайте антропогенное нарушение почвы.';
    }

    const phScalePct = clamp(Math.round(((soil.ph - 3.5) / 5.0) * 100), 0, 100);

    const seasonTabs = SEASONS.map(([k, name]) => `<button type="button" class="gx-tab ${k === seasonKey ? 'active' : ''}" data-season="${k}">${name}${k === seasonKey ? ' •' : ''}</button>`).join('');
    const seasonPanes = SEASONS.map(([k]) => {
      const list = biotope.fungi[k] || [];
      return `<div class="soil-tags-cloud gx-season-pane" data-pane="${k}" ${k === seasonKey ? '' : 'hidden'}>${
        list.length ? list.map(m => `<span class="soil-item-chip mushroom">🍄 ${esc(m)}</span>`).join('') : '<span class="muted" style="font-size:11.5px;">Для этого сезона активного слоя шляпочных грибов нет.</span>'}</div>`;
    }).join('');

    const alts = matches.slice(1, 4).map(m => `
      <div class="gx-alt"><span style="min-width:0;flex:1.4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(m.biotope.title)}">${esc(m.biotope.title.split(' / ')[0])}</span>
        <div class="gx-bar"><i style="width:${m.similarity}%;background:var(--accent);opacity:.7"></i></div><b style="min-width:32px;text-align:right;">${m.similarity}%</b></div>`).join('');

    const fmt = (v, d = 1) => (v == null ? '—' : (Math.round(v * Math.pow(10, d)) / Math.pow(10, d)));
    const profRows = soil.profile
      .filter(p => p.phh2o != null || p.clay != null || p.sand != null)
      .map(p => `<tr><td>${p.label} см</td><td>${fmt(p.phh2o)}</td><td>${fmt(p.clay, 0)}%</td><td>${fmt(p.sand, 0)}%</td><td>${fmt(p.soc, 0)}</td><td>${fmt(p.nitrogen)}</td></tr>`)
      .join('');

    const factorRows = fungal.factors.map(f => {
      const pct = Math.round(f.val * 100);
      const col = pct >= 70 ? '#16a34a' : pct >= 40 ? '#eab308' : '#f97316';
      return `<div class="gx-row"><span>${f.label}</span><b style="color:${col}">${f.text}</b></div><div class="gx-bar"><i style="width:${pct}%;background:${col}"></i></div>`;
    }).join('');

    const terrainHtml = terrain ? `
      <div class="soil-section-card">
        <div class="soil-section-header"><span>⛰️ Рельеф и микроклимат</span><b style="color:var(--text-main);font-size:13px;">${terrain.elevationM} м</b></div>
        <div class="gx-split">
          <div style="flex:none;text-align:center;">${compassSvg(terrain.aspectDeg)}<div class="gx-note" style="font-size:9.5px;">куда стекает вода</div></div>
          <div>
            <div style="font-weight:700;font-size:13px;color:var(--accent);">${terrain.icon} ${esc(terrain.aspectName)}${terrain.aspectDeg != null ? ` (${terrain.aspectDeg}°)` : ''}</div>
            <div class="gx-note" style="color:var(--text-main);">${esc(terrain.note)}</div>
          </div>
        </div>
        <div class="gx-grid">
          ${statBox('Уклон', terrain.slopeDeg + '°')}
          ${statBox('Относительно окрестности 300 м', sgn(terrain.rel300) + ' м')}
          ${statBox('Над ближайшим понижением', terrain.hLow + ' м')}
          ${statBox('Форма', terrain.isDepression ? 'Котловина' : terrain.isValleyBottom ? 'Дно лощины' : terrain.isRidge ? 'Гребень' : terrain.isFlat ? 'Равнина' : 'Склон')}
        </div>
        <div class="gx-row"><span class="gx-note">Потенциал увлажнения места</span><b>${Math.round(terrain.wetness * 100)}%</b></div>
        <div class="gx-bar"><i style="width:${Math.round(terrain.wetness * 100)}%;background:#0284c7"></i></div>
      </div>` : '';

    const climateHtml = agro ? `
      <div class="gx-row"><span class="gx-note">🌡️ Почва: 0 см / 6 см / 18 см</span><b>${sgn(agro.soilT0)} / ${sgn(agro.soilT6)} / ${sgn(agro.soilT18)}°C</b></div>
      <div class="gx-row"><span class="gx-note">💧 Баланс 7 дн (P − ET₀)</span><b>${sgn(agro.waterBalance)} мм</b></div>
      <div class="gx-row"><span class="gx-note">🌧️ Дожди 3 / 7 / 14 дн</span><b>${agro.rain3} / ${agro.rain7} / ${agro.rain14} мм</b></div>
      <div class="gx-row"><span class="gx-note">🌫️ Роса в мху</span><b>${agro.dewLikely ? '🟢 вероятна' : '🟡 слабая'}</b></div>
      ${renderClimateChart(agro)}` : '';

    content.innerHTML = `
      ${offlineBannerHtml}
      <div class="soil-hero-card">
        <div class="soil-hero-badge-row">
          <span class="soil-pill" style="border-color:${phI.color};color:${phI.color};font-weight:800;">pH ${soil.ph.toFixed(1)} · ${phI.tag}</span>
          ${agro ? `<span class="soil-pill ${moist.badgeClass}">${moist.icon} ${moist.title}</span>` : ''}
          <span class="soil-pill" style="border-color:var(--border);color:var(--text-muted);font-size:11px;">Сходство: ${top.similarity}%</span>
          <span class="soil-pill" style="border-color:var(--border);color:${matches.confidence >= 60 ? '#16a34a' : matches.confidence >= 35 ? '#eab308' : '#f97316'};font-size:11px;" title="Основано на: ${esc(matches.evidence.join(', '))}">Уверенность: ${matches.confidence}%</span>
        </div>
        <h4 class="soil-biotope-title">${esc(biotope.title)}</h4>
        <div class="soil-type-name">${esc(biotope.soilTypeRu)} · ${esc(tex.name)}</div>
        <p class="soil-biotope-desc">${esc(biotope.description)}</p>
        <div class="gx-note" style="margin:6px 0;">${lc && lc.hasAny
          ? `🛰️ Покров: <b>${esc(lcSummary || 'определён')}</b> (${esc((lc.sources || []).join(', '))})` + (lc.parkName ? ` · 🏞️ ${esc(lc.parkName)}` : '')
          : '🗺️ Данные о покрове недоступны — тип местности оценён только по почве и рельефу.'}
          <br>Опирался на: ${esc(matches.evidence.join(', '))}.</div>
        <div class="soil-tip-box"><b>💡 Практический вывод:</b> ${esc(contextualTip)}</div>
        <div class="gx-insights"><div style="font-weight:800;margin-bottom:2px;">🔎 Главное (всё в связке)</div>${insights.map(t => `<div>${t}</div>`).join('')}</div>
        ${matches.length > 1 ? `<div style="margin-top:10px;"><div class="gx-note" style="font-weight:700;margin-bottom:2px;">Ближайшие альтернативы:</div>${alts}</div>` : ''}
      </div>

      <div class="soil-section-card" style="border-left:4px solid ${fungal.color};">
        <div class="soil-section-header"><span>🍄 Индекс активности грибницы</span><b style="color:${fungal.color};font-size:13.5px;">${fungal.score}% · ${esc(fungal.phase)}</b></div>
        <div class="gx-bar"><i style="width:${fungal.score}%;background:${fungal.color}"></i></div>
        <div class="gx-note" style="color:var(--text-main);margin-top:6px;">${esc(fungal.detail)}</div>
        ${fungal.window ? `<div class="gx-insights" style="margin-top:6px;">⏱️ ${esc(fungal.window)}</div>` : ''}
        <div style="margin-top:8px;">${factorRows}</div>
        <div style="margin-top:8px;">${climateHtml}</div>
      </div>

      <div class="soil-section-card">
        <div class="soil-section-header"><span>🍄 Что искать (в ${MONTHS_PREP[month]} подсвечен текущий сезон)</span></div>
        <div class="gx-tabs" id="gx-soil-season-tabs">${seasonTabs}</div>
        ${seasonPanes}
        <div class="soil-section-header" style="margin-top:10px;"><span>🌿 Деревья и растения-индикаторы${lc && lc.openClearing && !lc.forestEdge ? ' (в самой точке кроны 0 м — характерно для опушек)' : ''}</span></div>
        <div class="soil-tags-cloud">
          ${biotope.trees.map(t => `<span class="soil-item-chip tree">🌲 ${esc(t)}</span>`).join('')}
          ${biotope.plants.map(p => `<span class="soil-item-chip plant">🌱 ${esc(p)}</span>`).join('')}
        </div>
      </div>

      ${renderLandCoverCard(lc)}


      ${terrainHtml}

      <div class="soil-section-card">
        <div class="soil-section-header"><span>🧪 Химия и сложение (SoilGrids 250 м)</span></div>

        <div class="soil-metric-block">
          <div class="soil-metric-header"><span>Кислотность 0–5 / 5–15 см</span><b style="color:${phI.color};font-size:15px;">pH ${soil.ph.toFixed(1)} / ${soil.phSub.toFixed(1)}</b></div>
          <div class="soil-ph-track"><div class="soil-ph-gradient"></div><div class="soil-ph-pointer" style="left:${phScalePct}%;"><span class="soil-ph-pointer-badge">${soil.ph.toFixed(1)}</span></div></div>
          <div class="soil-ph-labels"><span>3.5 кислая</span><span>6.0</span><span>7.0</span><span>8.5 щелочная</span></div>
        </div>

        <hr class="style-divider" style="margin:10px 0;">
        <div class="soil-metric-block">
          <div class="soil-metric-header"><span>Гранулометрия (0–30 см)</span><b style="color:var(--text-main);font-size:13px;">${esc(tex.name)}</b></div>
          <div class="soil-texture-bar-wrap">
            <div class="soil-tex-seg sand" style="width:${soil.sand}%;" title="Песок ${soil.sand}%">${soil.sand >= 15 ? `Песок ${soil.sand}%` : ''}</div>
            <div class="soil-tex-seg silt" style="width:${soil.silt}%;" title="Ил ${soil.silt}%">${soil.silt >= 15 ? `Ил ${soil.silt}%` : ''}</div>
            <div class="soil-tex-seg clay" style="width:${soil.clay}%;" title="Глина ${soil.clay}%">${soil.clay >= 15 ? `Глина ${soil.clay}%` : ''}</div>
          </div>
        </div>

        <hr class="style-divider" style="margin:10px 0;">
        <div class="gx-grid">
          ${statBox('Азот N', `${soil.nitrogen} г/кг`)}
          ${statBox('C:N' + (soil.cnEstimated ? ' (оценка)' : ''), soil.cn != null ? (soil.cnEstimated ? '~' : '') + soil.cn : '—')}
          ${statBox('Гумус', `~${humus.humusPct}%`)}
          ${statBox('ЕКО', `${soil.cec} смоль/кг`)}
          ${statBox('Каменистость', `${soil.cfvo}%`)}
          ${statBox('Плотность', `${soil.bdod} г/см³`)}
        </div>

        <hr class="style-divider" style="margin:10px 0;">
        <div class="soil-metric-header"><span>💦 Водные свойства (Saxton &amp; Rawls)</span><b style="color:${hydro.drainage.tone};">${hydro.drainage.label}</b></div>
        <div class="gx-grid">
          ${statBox('Пористость', Math.round(hydro.thetaS * 100) + '%')}
          ${statBox('Полевая влагоёмкость', Math.round(hydro.fc * 100) + '%')}
          ${statBox('Влажность завядания', Math.round(hydro.pwp * 100) + '%')}
          ${statBox('Ksat', hydro.ks + ' мм/ч')}
        </div>

        <hr class="style-divider" style="margin:10px 0;">
        <div class="gx-note" style="font-weight:700;margin-bottom:3px;">Профиль по глубине</div>
        <table class="gx-table"><thead><tr><th>Горизонт</th><th>pH</th><th>Глина</th><th>Песок</th><th>SOC г/кг</th><th>N г/кг</th></tr></thead><tbody>${profRows}</tbody></table>
      </div>

      <div class="nav-actions-grid inat-actions-grid" style="margin-top:12px;">
        <button type="button" class="action-card-btn primary" id="btn-soil-find-plants">🌿 Растения iNat вокруг</button>
        <button type="button" class="action-card-btn" id="btn-soil-to-water">🌊 Вода и заболоченность</button>
        <button type="button" class="action-card-btn" id="btn-soil-copy-report">📋 Скопировать отчёт</button>
      </div>

      <div class="inat-traits-source-note" style="margin-top:12px;">
        <span>📚 <b>ISRIC SoilGrids 2.0</b>, <b>Open-Meteo</b>. Расчёт — оценка, а не полевой замер.</span>
      </div>
      ${renderDebugAccordion()}
      ${renderRawDataAccordion(ctx)}
    `;

    content.querySelectorAll('#gx-soil-season-tabs .gx-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        content.querySelectorAll('#gx-soil-season-tabs .gx-tab').forEach(b => b.classList.toggle('active', b === btn));
        content.querySelectorAll('.gx-season-pane').forEach(p => { p.hidden = p.dataset.pane !== btn.dataset.season; });
      });
    });

    document.getElementById('btn-soil-find-plants')?.addEventListener('click', () => {
      closeDiagnosisModal();
      if (WM.inat && WM.inat.openQuickHubModal) WM.inat.openQuickHubModal();
    });

    document.getElementById('btn-soil-to-water')?.addEventListener('click', () => {
      closeDiagnosisModal();
      if (WM.water && WM.water.runDiagnosisForCoords) WM.water.runDiagnosisForCoords(lat, lon);
    });
    document.getElementById('btn-soil-copy-raw-json')?.addEventListener('click', () => {
      const pre = document.getElementById('soil-raw-json-pre');
      if (pre && pre.textContent) {
        navigator.clipboard.writeText(pre.textContent).then(() => {
          if (WM.ui && WM.ui.showToast) WM.ui.showToast('📋 Сырые данные почвы (JSON) скопированы');
        });
      }
    });

    document.getElementById('btn-soil-copy-report')?.addEventListener('click', () => {
      const plain = s => String(s).replace(/<[^>]+>/g, '');
      const text = [
        `🧪 Почвенно-биотопный анализ [${lat.toFixed(5)}, ${lon.toFixed(5)}]:`,
        `• Биотоп: ${biotope.title} (сходство ${top.similarity}%, уверенность ${matches.confidence}%)`,
        lc && lc.hasAny ? `• Покров: ${lcSummary || lc.tags.join(', ')}${lc.tags && lc.tags.length ? ` (OSM: ${lc.tags.join(', ')})` : ''}` : '',
        `• Почва: ${biotope.soilTypeRu}; ${tex.name}`,
        terrain ? `• Рельеф: ${terrain.elevationM} м, ${terrain.aspectName}, уклон ${terrain.slopeDeg}°, над понижением ${terrain.hLow} м` : '',
        `• pH ${soil.ph.toFixed(1)} (5–15 см: ${soil.phSub.toFixed(1)}); песок ${soil.sand}%, ил ${soil.silt}%, глина ${soil.clay}%`,
        `• N ${soil.nitrogen} г/кг, C:N ${soil.cn}, ЕКО ${soil.cec} смоль/кг, гумус ~${humus.humusPct}%, каменистость ${soil.cfvo}%`,
        `• Вода: ${hydro.drainage.label}, Ksat ${hydro.ks} мм/ч, ПВ ${Math.round(hydro.fc * 100)}%, ВЗ ${Math.round(hydro.pwp * 100)}%`,
        agro ? `• Погода: почва 6 см ${sgn(agro.soilT6)}°C, осадки 7/14 дн ${agro.rain7}/${agro.rain14} мм, баланс ${sgn(agro.waterBalance)} мм, ${moist.title}` : '',
        `• Грибной индекс: ${fungal.score}% (${fungal.phase})`,
        fungal.window ? `• ${fungal.window}` : '',
        `• Сейчас в сезоне: ${(biotope.fungi[seasonKey] || []).join(', ') || 'нет'}`,
        `• ${plain(insights[insights.length - 1])}`
      ].filter(Boolean).join('\n');
      navigator.clipboard.writeText(text).then(() => {
        if (WM.ui && WM.ui.showToast) WM.ui.showToast('📋 Отчёт о почве и рельефе скопирован');
      });
    });
  }

  async function runDiagnosisForCoords(lat, lon) {
    const modal = document.getElementById('modal-soil-diagnosis');
    const content = document.getElementById('soil-diagnosis-content');
    const headerCoords = document.getElementById('soil-diagnosis-coords');
    if (!modal || !content) return;

    if (abortController) abortController.abort();
    abortController = new AbortController();
    const signal = abortController.signal;

    if (headerCoords) headerCoords.textContent = `📍 ${lat.toFixed(5)}°, ${lon.toFixed(5)}°`;

    content.innerHTML = `
      <div class="soil-loading-wrap">
        <div class="lb-spinner" style="width:36px;height:36px;border-width:3px;"></div>
        <div class="soil-loading-text">Запрос профиля почвы (SoilGrids), рельефа и погоды…</div>
        <small class="hint-text" style="text-align:center;">pH, текстура, органика, C:N, водные свойства, уклон и экспозиция, осадки за 14 дней</small>
      </div>`;

    modal.classList.add('open');
    if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('soilDiagnosis');

    try {
      const results = await Promise.allSettled([
        (WM.soil && WM.soil.getSoilGrids ? WM.soil.getSoilGrids(lat, lon, signal) : getSoilGrids(lat, lon, signal)),
        fetchAgro(lat, lon, signal),
        fetchTerrain(lat, lon, signal),
        fetchLandCover(lat, lon, signal)
      ]);

      if (signal.aborted) return;

      const soil = results[0].status === 'fulfilled' ? results[0].value : null;
      const agro = results[1].status === 'fulfilled' ? results[1].value : null;
      const terrain = results[2].status === 'fulfilled' ? results[2].value : null;
      const lc = results[3] && results[3].status === 'fulfilled' ? results[3].value : null;

      if (!soil && !agro && !terrain) {
        throw new Error('Данные временно недоступны. Проверьте соединение с интернетом.');
      }

      renderDiagnosisResult({ soil, agro, terrain, lc, lat, lon });
    } catch (err) {
      if (signal.aborted || (err && err.name === 'AbortError')) return;
      const msg = (err && err.message) || 'Ошибка получения данных.';
      content.innerHTML = `
        <div class="sheet-empty-state" style="padding:24px 14px;">
          <div class="sheet-empty-icon">⚠️</div>
          <div class="sheet-empty-title">Сервис временно недоступен</div>
          <div class="sheet-empty-desc">${esc(msg)}</div>
          <button type="button" class="btn btn-primary" id="btn-soil-retry">↺ Повторить запрос</button>
        </div>
        ${renderDebugAccordion()}`;
      document.getElementById('btn-soil-retry')?.addEventListener('click', () => runDiagnosisForCoords(lat, lon));
    }
  }

  function openDiagnosis() {
    let lat, lon;
    const pickerMode = WM.picker ? WM.picker.getMode() : 'cross';
    if (pickerMode === 'cross' && WM.map) {
      const c = WM.map.getCenter(); lat = c.lat; lon = c.lng;
    } else if (WM.gpsState && WM.gpsState.lat != null) {
      lat = WM.gpsState.lat; lon = WM.gpsState.lng;
    } else if (WM.map) {
      const c = WM.map.getCenter(); lat = c.lat; lon = c.lng;
    } else {
      lat = 55.75124; lon = 37.61842;
    }
    runDiagnosisForCoords(lat, lon);
  }

  function closeDiagnosisModal(syncHistory = true) {
    if (abortController) { abortController.abort(); abortController = null; }
    const modal = document.getElementById('modal-soil-diagnosis');
    if (modal) modal.classList.remove('open');
    if (syncHistory && WM.ui && WM.ui.clearHistoryState) WM.ui.clearHistoryState('soilDiagnosis');
  }

  function init() {
    const modal = document.getElementById('modal-soil-diagnosis');
    if (!modal || modal._inited) return;
    modal._inited = true;
    ensureStyles();
    document.getElementById('soil-diagnosis-close-x')?.addEventListener('click', () => closeDiagnosisModal());
    document.getElementById('btn-soil-diagnosis-close')?.addEventListener('click', () => closeDiagnosisModal());
    modal.addEventListener('click', (e) => { if (e.target === modal) closeDiagnosisModal(); });
  }

  document.addEventListener('DOMContentLoaded', init);

  WM.soil = {
    init,
    openDiagnosis,
    closeDiagnosisModal,
    runDiagnosisForCoords,
    getSoilGrids,
    getTerrain: fetchTerrain,
    getLandCover: fetchLandCover,
    computeHydroProps,
    fetchAgro,
    matchBiotopes,
    computeFungalIndex,
    assessMoisture,
    whereToGo,
    usdaTexture,
    interpretPh,
    interpretHumus,
    interpretCN,
    interpretNitrogen,
    interpretCec,
    interpretStoniness,
    aspectInfo,
    seasonOfMonth,
    BIOTOPES
  };
})();