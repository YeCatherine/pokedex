/**
 * The Camera page's words in every UI language. They live with the feature
 * (like its code) and follow the app's language through useCameraText();
 * the shared dictionaries keep only the navigation label (nav.camera).
 */
import { useCallback } from 'react';
import { useI18n, type Language } from '../../i18n';

const en = {
  title: 'Camera',
  intro:
    'Point your camera at a creature, a toy, a drawing or a trading card. Everything runs on this device; no photo leaves it.',
  'tabs.label': 'What to do with the photo',
  'tabs.who': 'Who is this?',
  'tabs.card': 'Read my card',
  'picker.label': 'Take or choose a photo',
  'picker.hint': 'Or drop an image here, or paste one.',
  'picker.preview': 'Your photo',
  'model.title': 'Photo search model',
  'model.offer':
    'Matching a photo needs the CLIP image model ({model}) and the program that runs it, about {size} MB together. They download once, stay on this device and then work offline.',
  'model.saveData': 'Data saver is on. The download is large; consider Wi-Fi.',
  'model.download': 'Download model ({size} MB)',
  'model.downloading': 'Downloading the model…',
  'model.progress': '{loaded} of {total} MB',
  'model.downloadLabel': 'Model download',
  'model.ready': 'Model ready on {device}, loaded in {seconds} s.',
  'model.remove': 'Remove model',
  'model.error': 'The model could not load: {reason}',
  'model.reset': 'Reset',
  'who.needModel': 'Download the model first, then choose a photo.',
  'who.searching': 'Looking for the closest creatures…',
  'who.results': 'Closest matches, best first (searched in {ms} ms).',
  'who.resultsLabel': 'Closest matches',
  'who.failed': 'That image could not be read. Try another photo.',
  'card.title': 'Card reader',
  'card.language': 'Language on the card',
  'card.remove': 'Remove text reader',
  'card.offer':
    'Reading a card needs the Tesseract text reader, about {size} MB the first time (text for {languages}). It stays on this device and then works offline.',
  'card.download': 'Download text reader ({size} MB)',
  'card.loading': 'Loading the text reader…',
  'card.ready': 'Text reader ready.',
  'card.reading': 'Reading the card…',
  'card.match': 'This card shows {name}.',
  'card.unsure': 'Not sure. Is it one of these?',
  'card.none': 'No creature name found. Try a sharper, straight photo with the whole top of the card in view.',
  'card.text': 'Text read: {text}',
  'card.resultsLabel': 'Creatures the card may show',
  'card.error': 'The text reader could not start: {reason}'
};

export type CameraKey = keyof typeof en;
type Dictionary = { readonly [K in CameraKey]: string };

const de: Dictionary = {
  title: 'Kamera',
  intro:
    'Richte die Kamera auf ein Wesen, ein Spielzeug, eine Zeichnung oder eine Sammelkarte. Alles läuft auf diesem Gerät; kein Foto verlässt es.',
  'tabs.label': 'Was mit dem Foto geschehen soll',
  'tabs.who': 'Wer ist das?',
  'tabs.card': 'Karte lesen',
  'picker.label': 'Foto aufnehmen oder auswählen',
  'picker.hint': 'Oder ein Bild hierher ziehen oder einfügen.',
  'picker.preview': 'Dein Foto',
  'model.title': 'Modell für die Fotosuche',
  'model.offer':
    'Der Fotovergleich braucht das CLIP-Bildmodell ({model}) und das Programm, das es ausführt, zusammen etwa {size} MB. Beides wird einmal geladen, bleibt auf diesem Gerät und funktioniert dann offline.',
  'model.saveData': 'Datensparmodus ist an. Der Download ist groß; besser im WLAN.',
  'model.download': 'Modell laden ({size} MB)',
  'model.downloading': 'Modell wird geladen…',
  'model.progress': '{loaded} von {total} MB',
  'model.downloadLabel': 'Modell-Download',
  'model.ready': 'Modell bereit auf {device}, geladen in {seconds} s.',
  'model.remove': 'Modell entfernen',
  'model.error': 'Das Modell konnte nicht laden: {reason}',
  'model.reset': 'Zurücksetzen',
  'who.needModel': 'Lade zuerst das Modell und wähle dann ein Foto.',
  'who.searching': 'Suche nach den ähnlichsten Wesen…',
  'who.results': 'Ähnlichste Treffer, bester zuerst (gesucht in {ms} ms).',
  'who.resultsLabel': 'Ähnlichste Treffer',
  'who.failed': 'Dieses Bild ließ sich nicht lesen. Versuche ein anderes Foto.',
  'card.title': 'Kartenleser',
  'card.language': 'Sprache der Karte',
  'card.remove': 'Texterkenner entfernen',
  'card.offer':
    'Zum Lesen einer Karte braucht es den Texterkenner Tesseract, beim ersten Mal etwa {size} MB (Text für {languages}). Er bleibt auf diesem Gerät und funktioniert dann offline.',
  'card.download': 'Texterkenner laden ({size} MB)',
  'card.loading': 'Texterkenner wird geladen…',
  'card.ready': 'Texterkenner bereit.',
  'card.reading': 'Karte wird gelesen…',
  'card.match': 'Diese Karte zeigt {name}.',
  'card.unsure': 'Nicht sicher. Ist es eines davon?',
  'card.none':
    'Kein Name gefunden. Versuche ein schärferes, gerades Foto, auf dem der obere Teil der Karte ganz zu sehen ist.',
  'card.text': 'Gelesener Text: {text}',
  'card.resultsLabel': 'Wesen, die die Karte zeigen könnte',
  'card.error': 'Der Texterkenner konnte nicht starten: {reason}'
};

const fr: Dictionary = {
  title: 'Caméra',
  intro:
    'Visez une créature, un jouet, un dessin ou une carte à collectionner. Tout se passe sur cet appareil ; aucune photo n’en sort.',
  'tabs.label': 'Que faire de la photo',
  'tabs.who': 'Qui est-ce ?',
  'tabs.card': 'Lire ma carte',
  'picker.label': 'Prendre ou choisir une photo',
  'picker.hint': 'Ou déposez une image ici, ou collez-la.',
  'picker.preview': 'Votre photo',
  'model.title': 'Modèle de recherche par photo',
  'model.offer':
    'Comparer une photo demande le modèle d’images CLIP ({model}) et le programme qui l’exécute, environ {size} Mo en tout. Ils se téléchargent une fois, restent sur cet appareil et fonctionnent ensuite hors ligne.',
  'model.saveData': 'L’économiseur de données est activé. Le téléchargement est lourd ; préférez le Wi-Fi.',
  'model.download': 'Télécharger le modèle ({size} Mo)',
  'model.downloading': 'Téléchargement du modèle…',
  'model.progress': '{loaded} sur {total} Mo',
  'model.downloadLabel': 'Téléchargement du modèle',
  'model.ready': 'Modèle prêt sur {device}, chargé en {seconds} s.',
  'model.remove': 'Supprimer le modèle',
  'model.error': 'Le modèle n’a pas pu se charger : {reason}',
  'model.reset': 'Réinitialiser',
  'who.needModel': 'Téléchargez d’abord le modèle, puis choisissez une photo.',
  'who.searching': 'Recherche des créatures les plus proches…',
  'who.results': 'Les plus proches, la meilleure d’abord (recherche en {ms} ms).',
  'who.resultsLabel': 'Les plus proches',
  'who.failed': 'Cette image n’a pas pu être lue. Essayez une autre photo.',
  'card.title': 'Lecteur de cartes',
  'card.language': 'Langue de la carte',
  'card.remove': 'Supprimer le lecteur de texte',
  'card.offer':
    'Lire une carte demande le lecteur de texte Tesseract, environ {size} Mo la première fois (texte pour {languages}). Il reste sur cet appareil et fonctionne ensuite hors ligne.',
  'card.download': 'Télécharger le lecteur de texte ({size} Mo)',
  'card.loading': 'Chargement du lecteur de texte…',
  'card.ready': 'Lecteur de texte prêt.',
  'card.reading': 'Lecture de la carte…',
  'card.match': 'Cette carte montre {name}.',
  'card.unsure': 'Pas sûr. Est-ce l’une de celles-ci ?',
  'card.none': 'Aucun nom trouvé. Essayez une photo plus nette et droite, avec tout le haut de la carte visible.',
  'card.text': 'Texte lu : {text}',
  'card.resultsLabel': 'Créatures que la carte peut montrer',
  'card.error': 'Le lecteur de texte n’a pas pu démarrer : {reason}'
};

const es: Dictionary = {
  title: 'Cámara',
  intro:
    'Apunta la cámara a una criatura, un juguete, un dibujo o una carta coleccionable. Todo ocurre en este dispositivo; ninguna foto sale de él.',
  'tabs.label': 'Qué hacer con la foto',
  'tabs.who': '¿Quién es?',
  'tabs.card': 'Leer mi carta',
  'picker.label': 'Hacer o elegir una foto',
  'picker.hint': 'O suelta una imagen aquí, o pégala.',
  'picker.preview': 'Tu foto',
  'model.title': 'Modelo de búsqueda por foto',
  'model.offer':
    'Comparar una foto necesita el modelo de imágenes CLIP ({model}) y el programa que lo ejecuta, unos {size} MB en total. Se descargan una vez, se quedan en este dispositivo y luego funcionan sin conexión.',
  'model.saveData': 'El ahorro de datos está activado. La descarga es grande; mejor con Wi-Fi.',
  'model.download': 'Descargar modelo ({size} MB)',
  'model.downloading': 'Descargando el modelo…',
  'model.progress': '{loaded} de {total} MB',
  'model.downloadLabel': 'Descarga del modelo',
  'model.ready': 'Modelo listo en {device}, cargado en {seconds} s.',
  'model.remove': 'Quitar modelo',
  'model.error': 'El modelo no pudo cargarse: {reason}',
  'model.reset': 'Restablecer',
  'who.needModel': 'Descarga primero el modelo y luego elige una foto.',
  'who.searching': 'Buscando las criaturas más parecidas…',
  'who.results': 'Las más parecidas, la mejor primero (búsqueda en {ms} ms).',
  'who.resultsLabel': 'Las más parecidas',
  'who.failed': 'No se pudo leer esa imagen. Prueba con otra foto.',
  'card.title': 'Lector de cartas',
  'card.language': 'Idioma de la carta',
  'card.remove': 'Quitar el lector de texto',
  'card.offer':
    'Leer una carta necesita el lector de texto Tesseract, unos {size} MB la primera vez (texto para {languages}). Se queda en este dispositivo y luego funciona sin conexión.',
  'card.download': 'Descargar lector de texto ({size} MB)',
  'card.loading': 'Cargando el lector de texto…',
  'card.ready': 'Lector de texto listo.',
  'card.reading': 'Leyendo la carta…',
  'card.match': 'Esta carta muestra a {name}.',
  'card.unsure': 'No estoy seguro. ¿Es alguna de estas?',
  'card.none':
    'No se encontró ningún nombre. Prueba con una foto más nítida y recta, con toda la parte superior de la carta a la vista.',
  'card.text': 'Texto leído: {text}',
  'card.resultsLabel': 'Criaturas que puede mostrar la carta',
  'card.error': 'El lector de texto no pudo iniciarse: {reason}'
};

const it: Dictionary = {
  title: 'Fotocamera',
  intro:
    'Inquadra una creatura, un giocattolo, un disegno o una carta collezionabile. Tutto avviene su questo dispositivo; nessuna foto ne esce.',
  'tabs.label': 'Cosa fare con la foto',
  'tabs.who': 'Chi è?',
  'tabs.card': 'Leggi la mia carta',
  'picker.label': 'Scatta o scegli una foto',
  'picker.hint': 'Oppure trascina qui un’immagine, o incollala.',
  'picker.preview': 'La tua foto',
  'model.title': 'Modello di ricerca per foto',
  'model.offer':
    'Confrontare una foto richiede il modello di immagini CLIP ({model}) e il programma che lo esegue, circa {size} MB in tutto. Si scaricano una volta, restano su questo dispositivo e poi funzionano offline.',
  'model.saveData': 'Il risparmio dati è attivo. Il download è grande; meglio con il Wi-Fi.',
  'model.download': 'Scarica il modello ({size} MB)',
  'model.downloading': 'Download del modello…',
  'model.progress': '{loaded} di {total} MB',
  'model.downloadLabel': 'Download del modello',
  'model.ready': 'Modello pronto su {device}, caricato in {seconds} s.',
  'model.remove': 'Rimuovi il modello',
  'model.error': 'Il modello non si è caricato: {reason}',
  'model.reset': 'Reimposta',
  'who.needModel': 'Scarica prima il modello, poi scegli una foto.',
  'who.searching': 'Ricerca delle creature più simili…',
  'who.results': 'Le più simili, la migliore per prima (ricerca in {ms} ms).',
  'who.resultsLabel': 'Le più simili',
  'who.failed': 'Impossibile leggere l’immagine. Prova un’altra foto.',
  'card.title': 'Lettore di carte',
  'card.language': 'Lingua della carta',
  'card.remove': 'Rimuovi il lettore di testo',
  'card.offer':
    'Leggere una carta richiede il lettore di testo Tesseract, circa {size} MB la prima volta (testo per {languages}). Resta su questo dispositivo e poi funziona offline.',
  'card.download': 'Scarica il lettore di testo ({size} MB)',
  'card.loading': 'Caricamento del lettore di testo…',
  'card.ready': 'Lettore di testo pronto.',
  'card.reading': 'Lettura della carta…',
  'card.match': 'Questa carta mostra {name}.',
  'card.unsure': 'Non ne sono sicuro. È una di queste?',
  'card.none': 'Nessun nome trovato. Prova una foto più nitida e dritta, con tutta la parte alta della carta visibile.',
  'card.text': 'Testo letto: {text}',
  'card.resultsLabel': 'Creature che la carta può mostrare',
  'card.error': 'Il lettore di testo non si è avviato: {reason}'
};

const ja: Dictionary = {
  title: 'カメラ',
  intro:
    'いきもの、おもちゃ、イラスト、トレーディングカードにカメラを向けてください。処理はすべてこの端末の中で行われ、写真が外に送られることはありません。',
  'tabs.label': '写真で何をするか',
  'tabs.who': 'これはだれ？',
  'tabs.card': 'カードを読む',
  'picker.label': '写真を撮る・選ぶ',
  'picker.hint': 'ここに画像をドロップするか、貼り付けることもできます。',
  'picker.preview': 'あなたの写真',
  'model.title': '写真検索モデル',
  'model.offer':
    '写真の照合には CLIP 画像モデル（{model}）とその実行プログラム（合計約 {size} MB）が必要です。ダウンロードは一度だけで、この端末に保存され、以後はオフラインでも使えます。',
  'model.saveData': 'データセーバーがオンです。ダウンロードが大きいので Wi-Fi をおすすめします。',
  'model.download': 'モデルをダウンロード（{size} MB）',
  'model.downloading': 'モデルをダウンロード中…',
  'model.progress': '{total} MB 中 {loaded} MB',
  'model.downloadLabel': 'モデルのダウンロード',
  'model.ready': 'モデルの準備ができました（{device}、読み込み {seconds} 秒）。',
  'model.remove': 'モデルを削除',
  'model.error': 'モデルを読み込めませんでした: {reason}',
  'model.reset': 'リセット',
  'who.needModel': '先にモデルをダウンロードしてから写真を選んでください。',
  'who.searching': 'いちばん近いいきものを探しています…',
  'who.results': '近い順の結果です（検索 {ms} ミリ秒）。',
  'who.resultsLabel': '近い結果',
  'who.failed': 'この画像を読み取れませんでした。別の写真をお試しください。',
  'card.title': 'カードリーダー',
  'card.language': 'カードの言語',
  'card.remove': '文字認識を削除',
  'card.offer':
    'カードを読むには文字認識エンジン Tesseract が必要です。初回は約 {size} MB（{languages} の文字データ）。この端末に保存され、以後はオフラインでも使えます。',
  'card.download': '文字認識をダウンロード（{size} MB）',
  'card.loading': '文字認識を読み込み中…',
  'card.ready': '文字認識の準備ができました。',
  'card.reading': 'カードを読み取り中…',
  'card.match': 'このカードは{name}です。',
  'card.unsure': '自信がありません。この中にありますか？',
  'card.none': '名前が見つかりませんでした。カードの上部全体が写るよう、ピントの合ったまっすぐな写真でお試しください。',
  'card.text': '読み取った文字: {text}',
  'card.resultsLabel': 'カードに写っている可能性のあるいきもの',
  'card.error': '文字認識を開始できませんでした: {reason}'
};

const ko: Dictionary = {
  title: '카메라',
  intro:
    '생물, 장난감, 그림, 트레이딩 카드에 카메라를 대 보세요. 모든 처리는 이 기기 안에서 이루어지며 사진은 밖으로 나가지 않습니다.',
  'tabs.label': '사진으로 할 일',
  'tabs.who': '누구일까?',
  'tabs.card': '내 카드 읽기',
  'picker.label': '사진 찍기 또는 선택',
  'picker.hint': '여기에 이미지를 끌어다 놓거나 붙여 넣을 수도 있습니다.',
  'picker.preview': '내 사진',
  'model.title': '사진 검색 모델',
  'model.offer':
    '사진 비교에는 CLIP 이미지 모델({model})과 실행 프로그램(합계 약 {size} MB)이 필요합니다. 한 번만 내려받아 이 기기에 보관되며 이후에는 오프라인에서도 작동합니다.',
  'model.saveData': '데이터 절약 모드가 켜져 있습니다. 용량이 크니 Wi-Fi를 권장합니다.',
  'model.download': '모델 내려받기 ({size} MB)',
  'model.downloading': '모델을 내려받는 중…',
  'model.progress': '{total} MB 중 {loaded} MB',
  'model.downloadLabel': '모델 내려받기',
  'model.ready': '모델 준비 완료({device}, {seconds}초 만에 로드).',
  'model.remove': '모델 삭제',
  'model.error': '모델을 불러오지 못했습니다: {reason}',
  'model.reset': '초기화',
  'who.needModel': '먼저 모델을 내려받은 뒤 사진을 선택하세요.',
  'who.searching': '가장 비슷한 생물을 찾는 중…',
  'who.results': '가장 비슷한 순서입니다({ms}ms 동안 검색).',
  'who.resultsLabel': '가장 비슷한 결과',
  'who.failed': '이 이미지를 읽을 수 없습니다. 다른 사진을 사용해 보세요.',
  'card.title': '카드 리더',
  'card.language': '카드의 언어',
  'card.remove': '텍스트 인식기 제거',
  'card.offer':
    '카드를 읽으려면 텍스트 인식기 Tesseract가 필요합니다. 처음에 약 {size} MB({languages} 텍스트 데이터)를 내려받으며, 이 기기에 보관되어 이후에는 오프라인에서도 작동합니다.',
  'card.download': '텍스트 인식기 내려받기 ({size} MB)',
  'card.loading': '텍스트 인식기를 불러오는 중…',
  'card.ready': '텍스트 인식기 준비 완료.',
  'card.reading': '카드를 읽는 중…',
  'card.match': '이 카드는 {name}입니다.',
  'card.unsure': '확실하지 않습니다. 이 중에 있나요?',
  'card.none': '이름을 찾지 못했습니다. 카드 윗부분 전체가 보이도록 선명하고 반듯한 사진으로 다시 시도해 보세요.',
  'card.text': '읽은 텍스트: {text}',
  'card.resultsLabel': '카드에 있을 수 있는 생물',
  'card.error': '텍스트 인식기를 시작하지 못했습니다: {reason}'
};

const zhHans: Dictionary = {
  title: '相机',
  intro: '把相机对准一只生物、玩具、图画或集换式卡牌。所有处理都在本设备上完成，照片不会离开设备。',
  'tabs.label': '用这张照片做什么',
  'tabs.who': '这是谁？',
  'tabs.card': '读我的卡牌',
  'picker.label': '拍照或选择照片',
  'picker.hint': '也可以把图片拖到这里或直接粘贴。',
  'picker.preview': '你的照片',
  'model.title': '照片搜索模型',
  'model.offer':
    '比对照片需要 CLIP 图像模型（{model}）及其运行程序（共约 {size} MB）。只需下载一次，保存在本设备上，之后可离线使用。',
  'model.saveData': '已开启省流量模式。下载较大，建议使用 Wi-Fi。',
  'model.download': '下载模型（{size} MB）',
  'model.downloading': '正在下载模型…',
  'model.progress': '{loaded} / {total} MB',
  'model.downloadLabel': '模型下载',
  'model.ready': '模型已就绪（{device}，加载用时 {seconds} 秒）。',
  'model.remove': '删除模型',
  'model.error': '模型无法加载：{reason}',
  'model.reset': '重置',
  'who.needModel': '请先下载模型，再选择照片。',
  'who.searching': '正在寻找最相似的生物…',
  'who.results': '最相似的结果，按相似度排列（搜索用时 {ms} 毫秒）。',
  'who.resultsLabel': '最相似的结果',
  'who.failed': '无法读取这张图片，请换一张照片。',
  'card.title': '卡牌读取',
  'card.language': '卡牌上的语言',
  'card.remove': '移除文字识别',
  'card.offer':
    '读取卡牌需要 Tesseract 文字识别，首次约 {size} MB（{languages} 的文字数据）。它会保存在本设备上，之后可离线使用。',
  'card.download': '下载文字识别（{size} MB）',
  'card.loading': '正在加载文字识别…',
  'card.ready': '文字识别已就绪。',
  'card.reading': '正在读取卡牌…',
  'card.match': '这张卡牌是{name}。',
  'card.unsure': '不太确定。是下面其中之一吗？',
  'card.none': '没有找到名字。请拍一张更清晰、端正的照片，并让卡牌上方完整入镜。',
  'card.text': '识别到的文字：{text}',
  'card.resultsLabel': '卡牌上可能的生物',
  'card.error': '文字识别无法启动：{reason}'
};

export const CAMERA_MESSAGES: Record<Language, Dictionary> = { en, de, fr, es, it, ja, ko, 'zh-Hans': zhHans };

const fill = (template: string, params?: Record<string, string | number>) =>
  params
    ? template.replace(/\{(\w+)\}/g, (m, k: string) => (params[k] === undefined ? m : String(params[k])))
    : template;

/** The Camera page's translator, in the app's current language. */
export const useCameraText = () => {
  const { language, formatNumber } = useI18n();
  const dictionary = CAMERA_MESSAGES[language] ?? en;
  return useCallback(
    (key: CameraKey, params?: Record<string, string | number>) =>
      fill(
        dictionary[key] ?? en[key],
        params &&
          Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === 'number' ? formatNumber(v) : v]))
      ),
    [dictionary, formatNumber]
  );
};
