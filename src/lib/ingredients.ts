/**
 * Base ingredients, offered when a chef names one in a private message.
 *
 * Sent as a code ("ing:RICOTTA"), so each reader sees it in their own
 * language. Codes are permanent: they are stored in messages. What the list
 * does not have is typed, and travels as plain text.
 *
 * One line each: CODE|en|fr|it|es
 */
const ROWS = `
ONION|onion|oignon|cipolla|cebolla
RED_ONION|red onion|oignon rouge|cipolla rossa|cebolla roja
SPRING_ONION|spring onion|oignon nouveau|cipollotto|cebolleta
SHALLOT|shallot|échalote|scalogno|chalota
GARLIC|garlic|ail|aglio|ajo
LEEK|leek|poireau|porro|puerro
CARROT|carrot|carotte|carota|zanahoria
CELERY|celery|céleri|sedano|apio
CELERIAC|celeriac|céleri-rave|sedano rapa|apionabo
TOMATO|tomato|tomate|pomodoro|tomate
CHERRY_TOMATO|cherry tomato|tomate cerise|pomodorino|tomate cherry
SUN_DRIED_TOMATO|sun-dried tomato|tomate séchée|pomodoro secco|tomate seco
TOMATO_PASSATA|tomato passata|coulis de tomate|passata di pomodoro|tomate triturado
TOMATO_PASTE|tomato paste|concentré de tomate|concentrato di pomodoro|concentrado de tomate
POTATO|potato|pomme de terre|patata|patata
SWEET_POTATO|sweet potato|patate douce|patata dolce|boniato
AUBERGINE|aubergine|aubergine|melanzana|berenjena
COURGETTE|courgette|courgette|zucchina|calabacín
PUMPKIN|pumpkin|potiron|zucca|calabaza
BUTTERNUT|butternut squash|courge butternut|zucca violina|calabaza cacahuete
CUCUMBER|cucumber|concombre|cetriolo|pepino
BELL_PEPPER|bell pepper|poivron|peperone|pimiento
CHILLI|chilli|piment|peperoncino|guindilla
SPINACH|spinach|épinards|spinaci|espinacas
CHARD|chard|blettes|bietole|acelgas
KALE|kale|chou kale|cavolo riccio|col rizada
CABBAGE|cabbage|chou|cavolo cappuccio|repollo
RED_CABBAGE|red cabbage|chou rouge|cavolo rosso|lombarda
SAVOY_CABBAGE|savoy cabbage|chou de Savoie|verza|col de Milán
CAULIFLOWER|cauliflower|chou-fleur|cavolfiore|coliflor
BROCCOLI|broccoli|brocoli|broccoli|brócoli
BRUSSELS_SPROUTS|Brussels sprouts|choux de Bruxelles|cavoletti di Bruxelles|coles de Bruselas
LETTUCE|lettuce|laitue|lattuga|lechuga
ROCKET|rocket|roquette|rucola|rúcula
RADICCHIO|radicchio|trévise|radicchio|achicoria roja
ENDIVE|chicory|endive|indivia belga|endibia
FENNEL|fennel|fenouil|finocchio|hinojo
ASPARAGUS|asparagus|asperge|asparago|espárrago
ARTICHOKE|artichoke|artichaut|carciofo|alcachofa
GREEN_BEANS|green beans|haricots verts|fagiolini|judías verdes
PEAS|peas|petits pois|piselli|guisantes
SWEETCORN|sweetcorn|maïs|mais|maíz
BEETROOT|beetroot|betterave|barbabietola|remolacha
RADISH|radish|radis|ravanello|rábano
TURNIP|turnip|navet|rapa|nabo
PARSNIP|parsnip|panais|pastinaca|chirivía
MUSHROOM|mushroom|champignon|fungo|champiñón
PORCINI|porcini|cèpe|fungo porcino|boletus
SHIITAKE|shiitake|shiitaké|shiitake|shiitake
TRUFFLE|truffle|truffe|tartufo|trufa
AVOCADO|avocado|avocat|avocado|aguacate
OLIVES|olives|olives|olive|aceitunas
CAPERS|capers|câpres|capperi|alcaparras
GHERKINS|gherkins|cornichons|cetriolini|pepinillos
SEAWEED|seaweed|algue|alga|alga
APPLE|apple|pomme|mela|manzana
PEAR|pear|poire|pera|pera
BANANA|banana|banane|banana|plátano
ORANGE|orange|orange|arancia|naranja
MANDARIN|mandarin|mandarine|mandarino|mandarina
LEMON|lemon|citron|limone|limón
LIME|lime|citron vert|lime|lima
GRAPEFRUIT|grapefruit|pamplemousse|pompelmo|pomelo
STRAWBERRY|strawberry|fraise|fragola|fresa
RASPBERRY|raspberry|framboise|lampone|frambuesa
BLUEBERRY|blueberry|myrtille|mirtillo|arándano
BLACKBERRY|blackberry|mûre|mora|mora
CHERRY|cherry|cerise|ciliegia|cereza
PEACH|peach|pêche|pesca|melocotón
APRICOT|apricot|abricot|albicocca|albaricoque
PLUM|plum|prune|prugna|ciruela
GRAPES|grapes|raisin|uva|uvas
FIG|fig|figue|fico|higo
POMEGRANATE|pomegranate|grenade|melagrana|granada
MELON|melon|melon|melone|melón
WATERMELON|watermelon|pastèque|anguria|sandía
PINEAPPLE|pineapple|ananas|ananas|piña
MANGO|mango|mangue|mango|mango
KIWI|kiwi|kiwi|kiwi|kiwi
PASSION_FRUIT|passion fruit|fruit de la passion|frutto della passione|maracuyá
COCONUT|coconut|noix de coco|cocco|coco
DATES|dates|dattes|datteri|dátiles
RAISINS|raisins|raisins secs|uvetta|pasas
PRUNES|prunes|pruneaux|prugne secche|ciruelas pasas
CHESTNUT|chestnut|châtaigne|castagna|castaña
CHICKEN|chicken|poulet|pollo|pollo
TURKEY|turkey|dinde|tacchino|pavo
DUCK|duck|canard|anatra|pato
BEEF|beef|bœuf|manzo|ternera
MINCED_BEEF|minced beef|bœuf haché|macinato di manzo|carne picada
VEAL|veal|veau|vitello|ternera lechal
PORK|pork|porc|maiale|cerdo
LAMB|lamb|agneau|agnello|cordero
RABBIT|rabbit|lapin|coniglio|conejo
SAUSAGE|sausage|saucisse|salsiccia|salchicha
BACON|bacon|lardons|pancetta|panceta
GUANCIALE|guanciale|guanciale|guanciale|guanciale
COOKED_HAM|cooked ham|jambon blanc|prosciutto cotto|jamón cocido
CURED_HAM|cured ham|jambon cru|prosciutto crudo|jamón serrano
CHORIZO|chorizo|chorizo|chorizo|chorizo
SALMON|salmon|saumon|salmone|salmón
SMOKED_SALMON|smoked salmon|saumon fumé|salmone affumicato|salmón ahumado
TUNA|tuna|thon|tonno|atún
COD|cod|cabillaud|merluzzo|bacalao fresco
SALT_COD|salt cod|morue|baccalà|bacalao
SEA_BASS|sea bass|bar|branzino|lubina
SEA_BREAM|sea bream|daurade|orata|dorada
TROUT|trout|truite|trota|trucha
MACKEREL|mackerel|maquereau|sgombro|caballa
SARDINES|sardines|sardines|sardine|sardinas
ANCHOVIES|anchovies|anchois|acciughe|anchoas
PRAWNS|prawns|crevettes|gamberi|gambas
CRAB|crab|crabe|granchio|cangrejo
LOBSTER|lobster|homard|astice|bogavante
MUSSELS|mussels|moules|cozze|mejillones
CLAMS|clams|palourdes|vongole|almejas
SCALLOPS|scallops|noix de Saint-Jacques|capesante|vieiras
SQUID|squid|calamar|calamaro|calamar
OCTOPUS|octopus|poulpe|polpo|pulpo
EGG|egg|œuf|uovo|huevo
MILK|milk|lait|latte|leche
OAT_MILK|oat milk|lait d’avoine|latte d’avena|bebida de avena
SOY_MILK|soy milk|lait de soja|latte di soia|bebida de soja
ALMOND_MILK|almond milk|lait d’amande|latte di mandorla|leche de almendras
COCONUT_MILK|coconut milk|lait de coco|latte di cocco|leche de coco
CREAM|cream|crème liquide|panna|nata
SOUR_CREAM|sour cream|crème aigre|panna acida|nata agria
CREME_FRAICHE|crème fraîche|crème fraîche|crème fraîche|crème fraîche
BUTTER|butter|beurre|burro|mantequilla
MARGARINE|margarine|margarine|margarina|margarina
YOGURT|yogurt|yaourt|yogurt|yogur
GREEK_YOGURT|Greek yogurt|yaourt grec|yogurt greco|yogur griego
MASCARPONE|mascarpone|mascarpone|mascarpone|mascarpone
RICOTTA|ricotta|ricotta|ricotta|ricotta
CREAM_CHEESE|cream cheese|fromage à tartiner|formaggio spalmabile|queso crema
MOZZARELLA|mozzarella|mozzarella|mozzarella|mozzarella
BURRATA|burrata|burrata|burrata|burrata
PARMESAN|parmesan|parmesan|parmigiano|parmesano
PECORINO|pecorino|pecorino|pecorino|pecorino
GORGONZOLA|gorgonzola|gorgonzola|gorgonzola|gorgonzola
BLUE_CHEESE|blue cheese|fromage bleu|formaggio erborinato|queso azul
FETA|feta|feta|feta|feta
GOAT_CHEESE|goat’s cheese|fromage de chèvre|formaggio di capra|queso de cabra
GRUYERE|gruyère|gruyère|groviera|gruyer
CHEDDAR|cheddar|cheddar|cheddar|cheddar
BRIE|brie|brie|brie|brie
HALLOUMI|halloumi|halloumi|halloumi|halloumi
TOFU|tofu|tofu|tofu|tofu
TEMPEH|tempeh|tempeh|tempeh|tempeh
SEITAN|seitan|seitan|seitan|seitán
RICE|rice|riz|riso|arroz
RISOTTO_RICE|risotto rice|riz à risotto|riso per risotti|arroz para risotto
BASMATI_RICE|basmati rice|riz basmati|riso basmati|arroz basmati
PASTA|pasta|pâtes|pasta|pasta
SPAGHETTI|spaghetti|spaghettis|spaghetti|espaguetis
LASAGNE_SHEETS|lasagne sheets|feuilles de lasagne|sfoglie per lasagne|placas de lasaña
GNOCCHI|gnocchi|gnocchis|gnocchi|ñoquis
NOODLES|noodles|nouilles|noodles|fideos
COUSCOUS|couscous|couscous|couscous|cuscús
BULGUR|bulgur|boulgour|bulgur|bulgur
QUINOA|quinoa|quinoa|quinoa|quinoa
POLENTA|polenta|polenta|polenta|polenta
BARLEY|barley|orge|orzo|cebada
SPELT|spelt|épeautre|farro|espelta
OATS|oats|flocons d’avoine|fiocchi d’avena|copos de avena
SEMOLINA|semolina|semoule|semola|sémola
BREAD|bread|pain|pane|pan
BREADCRUMBS|breadcrumbs|chapelure|pangrattato|pan rallado
TORTILLA|tortilla wrap|tortilla de blé|piadina|tortilla de trigo
LENTILS|lentils|lentilles|lenticchie|lentejas
CHICKPEAS|chickpeas|pois chiches|ceci|garbanzos
WHITE_BEANS|white beans|haricots blancs|fagioli bianchi|alubias blancas
KIDNEY_BEANS|kidney beans|haricots rouges|fagioli rossi|alubias rojas
BLACK_BEANS|black beans|haricots noirs|fagioli neri|alubias negras
BROAD_BEANS|broad beans|fèves|fave|habas
EDAMAME|edamame|edamame|edamame|edamame
FLOUR|flour|farine|farina|harina
WHOLEMEAL_FLOUR|wholemeal flour|farine complète|farina integrale|harina integral
GLUTEN_FREE_FLOUR|gluten-free flour|farine sans gluten|farina senza glutine|harina sin gluten
RICE_FLOUR|rice flour|farine de riz|farina di riso|harina de arroz
CHICKPEA_FLOUR|chickpea flour|farine de pois chiche|farina di ceci|harina de garbanzo
ALMOND_FLOUR|ground almonds|poudre d’amande|farina di mandorle|almendra molida
CORNFLOUR|cornflour|maïzena|amido di mais|maicena
POTATO_STARCH|potato starch|fécule de pomme de terre|fecola di patate|fécula de patata
YEAST|yeast|levure de boulanger|lievito di birra|levadura de panadería
BAKING_POWDER|baking powder|levure chimique|lievito per dolci|levadura química
BICARBONATE|bicarbonate of soda|bicarbonate|bicarbonato|bicarbonato
GELATINE|gelatine|gélatine|gelatina in fogli|gelatina
AGAR|agar-agar|agar-agar|agar-agar|agar-agar
PUFF_PASTRY|puff pastry|pâte feuilletée|pasta sfoglia|hojaldre
SHORTCRUST_PASTRY|shortcrust pastry|pâte brisée|pasta brisée|masa quebrada
FILO_PASTRY|filo pastry|pâte filo|pasta fillo|masa filo
LADYFINGERS|ladyfingers|biscuits à la cuillère|savoiardi|bizcochos de soletilla
BISCUITS|biscuits|biscuits|biscotti|galletas
SUGAR|sugar|sucre|zucchero|azúcar
BROWN_SUGAR|brown sugar|cassonade|zucchero di canna|azúcar moreno
ICING_SUGAR|icing sugar|sucre glace|zucchero a velo|azúcar glas
SWEETENER|sweetener|édulcorant|dolcificante|edulcorante
HONEY|honey|miel|miele|miel
MAPLE_SYRUP|maple syrup|sirop d’érable|sciroppo d’acero|sirope de arce
AGAVE_SYRUP|agave syrup|sirop d’agave|sciroppo d’agave|sirope de agave
JAM|jam|confiture|marmellata|mermelada
DARK_CHOCOLATE|dark chocolate|chocolat noir|cioccolato fondente|chocolate negro
MILK_CHOCOLATE|milk chocolate|chocolat au lait|cioccolato al latte|chocolate con leche
WHITE_CHOCOLATE|white chocolate|chocolat blanc|cioccolato bianco|chocolate blanco
COCOA|cocoa|cacao|cacao|cacao
COFFEE|coffee|café|caffè|café
VANILLA|vanilla|vanille|vaniglia|vainilla
ALMONDS|almonds|amandes|mandorle|almendras
WALNUTS|walnuts|noix|noci|nueces
HAZELNUTS|hazelnuts|noisettes|nocciole|avellanas
PISTACHIOS|pistachios|pistaches|pistacchi|pistachos
CASHEWS|cashews|noix de cajou|anacardi|anacardos
PECANS|pecans|noix de pécan|noci pecan|pecanas
PEANUTS|peanuts|cacahuètes|arachidi|cacahuetes
PEANUT_BUTTER|peanut butter|beurre de cacahuète|burro d’arachidi|crema de cacahuete
PINE_NUTS|pine nuts|pignons de pin|pinoli|piñones
SESAME|sesame seeds|graines de sésame|semi di sesamo|semillas de sésamo
TAHINI|tahini|tahini|tahina|tahini
SUNFLOWER_SEEDS|sunflower seeds|graines de tournesol|semi di girasole|pipas de girasol
PUMPKIN_SEEDS|pumpkin seeds|graines de courge|semi di zucca|pipas de calabaza
CHIA_SEEDS|chia seeds|graines de chia|semi di chia|semillas de chía
FLAX_SEEDS|flax seeds|graines de lin|semi di lino|semillas de lino
POPPY_SEEDS|poppy seeds|graines de pavot|semi di papavero|semillas de amapola
OLIVE_OIL|olive oil|huile d’olive|olio d’oliva|aceite de oliva
SUNFLOWER_OIL|sunflower oil|huile de tournesol|olio di girasole|aceite de girasol
SESAME_OIL|sesame oil|huile de sésame|olio di sesamo|aceite de sésamo
COCONUT_OIL|coconut oil|huile de coco|olio di cocco|aceite de coco
LARD|lard|saindoux|strutto|manteca de cerdo
VINEGAR|vinegar|vinaigre|aceto|vinagre
BALSAMIC_VINEGAR|balsamic vinegar|vinaigre balsamique|aceto balsamico|vinagre balsámico
RED_WINE|red wine|vin rouge|vino rosso|vino tinto
WHITE_WINE|white wine|vin blanc|vino bianco|vino blanco
BEER|beer|bière|birra|cerveza
RUM|rum|rhum|rum|ron
STOCK|stock|bouillon|brodo|caldo
VEGETABLE_STOCK|vegetable stock|bouillon de légumes|brodo vegetale|caldo de verduras
SOY_SAUCE|soy sauce|sauce soja|salsa di soia|salsa de soja
FISH_SAUCE|fish sauce|sauce de poisson|salsa di pesce|salsa de pescado
MISO|miso|miso|miso|miso
MUSTARD|mustard|moutarde|senape|mostaza
MAYONNAISE|mayonnaise|mayonnaise|maionese|mayonesa
KETCHUP|ketchup|ketchup|ketchup|kétchup
PESTO|pesto|pesto|pesto|pesto
HARISSA|harissa|harissa|harissa|harissa
CURRY_PASTE|curry paste|pâte de curry|pasta di curry|pasta de curry
SALT|salt|sel|sale|sal
PEPPER|black pepper|poivre|pepe|pimienta
PAPRIKA|paprika|paprika|paprika|pimentón
CUMIN|cumin|cumin|cumino|comino
CORIANDER|coriander|coriandre|coriandolo|cilantro
TURMERIC|turmeric|curcuma|curcuma|cúrcuma
CURRY_POWDER|curry powder|curry en poudre|curry in polvere|curry en polvo
GINGER|ginger|gingembre|zenzero|jengibre
CINNAMON|cinnamon|cannelle|cannella|canela
NUTMEG|nutmeg|noix de muscade|noce moscata|nuez moscada
CLOVES|cloves|clous de girofle|chiodi di garofano|clavo
CARDAMOM|cardamom|cardamome|cardamomo|cardamomo
STAR_ANISE|star anise|badiane|anice stellato|anís estrellado
SAFFRON|saffron|safran|zafferano|azafrán
BASIL|basil|basilic|basilico|albahaca
PARSLEY|parsley|persil|prezzemolo|perejil
MINT|mint|menthe|menta|menta
ROSEMARY|rosemary|romarin|rosmarino|romero
THYME|thyme|thym|timo|tomillo
SAGE|sage|sauge|salvia|salvia
OREGANO|oregano|origan|origano|orégano
BAY_LEAF|bay leaf|laurier|alloro|laurel
DILL|dill|aneth|aneto|eneldo
CHIVES|chives|ciboulette|erba cipollina|cebollino
TARRAGON|tarragon|estragon|dragoncello|estragón
LEMONGRASS|lemongrass|citronnelle|citronella|hierba limón
`

type Names = Record<'en' | 'fr' | 'it' | 'es', string>

const NAMES = new Map<string, Names>(
  ROWS.trim()
    .split('\n')
    .map((row) => {
      const [code, en, fr, it, es] = row.trim().split('|')
      return [code, { en, fr, it, es }]
    }),
)

const PREFIX = 'ing:'

const nameIn = (names: Names, locale: string) => names[locale.slice(0, 2) as keyof Names] ?? names.en

/** Lower case, no accents: "echalote" finds "échalote". */
export const plain = (s: string) =>
  s.trim().toLowerCase().replace(/œ/g, 'oe').replace(/’/g, "'").normalize('NFD').replace(/\p{M}/gu, '')

/** The whole list in one language, alphabetically. */
export function ingredientNames(locale: string): string[] {
  return [...NAMES.values()].map((n) => nameIn(n, locale)).sort((a, b) => a.localeCompare(b, locale))
}

/** What matches the typed text, names starting with it first. */
export function searchNames(names: string[], query: string): string[] {
  const q = plain(query)
  if (!q) return names
  const hits = names.filter((n) => plain(n).includes(q))
  return [...hits.filter((n) => plain(n).startsWith(q)), ...hits.filter((n) => !plain(n).startsWith(q))]
}

/** A name from the list becomes its code; anything else stays as typed. */
export function encodeIngredient(text: string, locale: string): string {
  const wanted = plain(text)
  for (const [code, names] of NAMES) if (plain(nameIn(names, locale)) === wanted) return PREFIX + code
  return text.trim()
}

/** Every code inside a text, in the reader's language. */
export function decodeIngredients(text: string, locale: string): string {
  return text.replace(/ing:([A-Z_]+)/g, (whole, code: string) => {
    const names = NAMES.get(code)
    return names ? nameIn(names, locale) : whole
  })
}
