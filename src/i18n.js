// The texts of the interface: one dictionary, English and French shipped. Pure functions (browser + Node).
//
// A component never writes a word of its own: it asks `msg(key, params, lang)`. The language is the one of
// the element (`lang` on it or on a parent, as HTML inherits it), else of the page (<html lang>), else English.
// Numbers and dates follow the same language, unless `variables.locale` gives another locale.
//
// An app gives its own texts in two ways, both keyed by language:
// - in a page of its own, `BIComponents.setMessages('fr', { 'table.search': 'Chercher' })` (or `setMessages`
//   imported from this module): some keys of a shipped language, or a whole new language ('de');
// - from a Host (a sandboxed frame runs no script of the Host): `state: { variables: { messages: { fr: {...} } } }`,
//   or in a page `window.dashboard.sync({ variables: { messages } })`. Components drawn already follow.
// A key missing in a language is taken from the next one: fr-CA, then fr, then English.

// {name} in a text is replaced by the parameter of that name
export const MESSAGES = {
  en: {
    // States of a component
    'state.loading': 'Loading',
    'state.empty': 'No data',
    'state.waiting_period': 'Choose a period to see the data',
    'state.waiting': 'Choose {label} to see the data',
    // An answer computed from a view written in the dashboard (<source-view>), not from the measures of the engine
    'badge.exploratory': 'Exploratory',
    'badge.exploratory_title': 'Computed from a view written for this dashboard, not from a certified measure',
    // Errors shown to viewers (the errors of an author, in attributes, stay in English: the validator reports them)
    'error.timeout': 'No answer after {seconds} s',
    'error.refused': 'The server refused the queries (HTTP {status})',
    // A tag that cites a result of query_data (table="q_...") the page does not hold
    'error.not_kept': 'Figures not kept: the result {id} is not in this page.',
    // A page of its own with no source tag, outside Claude (connectors/no_source.js)
    'error.no_source': 'No data source: this page names none (<source-table>, <source-api>...).',
    'error.view_unsupported': 'The view {table} cannot be read: views (<source-view>) are not supported by this source.',
    'error.no_bins': 'This server does not compute bins: a histogram needs an engine that reads the bins field of the query and answers meta.bins.',
    // <source-table>: DuckDB-WASM, which runs in the browser (connectors/duckdb-wasm.js)
    'error.engine_start': 'The data engine of this page (DuckDB-WASM) could not start: {reason}',
    'error.engine_claude': 'A Claude artifact cannot run DuckDB-WASM (<source-table>): its page may not download the engine. Read the figures through the MCP connector of the dashboards instead.',
    'error.engine_blocked': 'the page may not download it (its security policy, or the network)',
    'error.engine_timeout': 'no answer after {seconds} s (blocked by the security policy of the page, or by the network?)',
    'error.download': 'Could not download {url}: {reason}',
    'error.download_network': 'no answer from the server, or it does not allow this page to read the file (CORS)',
    'error.load_timeout': 'The table {name} took more than {seconds} s to load.',
    // A dashboard in a Claude artifact, answered by an MCP connector of the viewer (connectors/claude-mcp.js)
    'mcp.connecting': 'Connecting to your connectors…',
    'mcp.unavailable': 'Open this dashboard in claude.ai, with the connector of its figures, to see them.',
    'mcp.no_server': 'None of your connectors answers {tool}: add the connector of the dashboards in Claude (Settings, Connectors), and allow this dashboard to use it.',
    'mcp.allow': 'Allow',
    'mcp.retry': 'Retry',
    'mcp.unknown': 'The connector {server} did not answer the queries: {message}',
    'mcp.needs_reauth': 'Reconnect the connector {server} in Claude (Settings, Connectors) to see the figures.',
    'mcp.server_not_connected': 'Add the connector {server} in Claude (Settings, Connectors) to see the figures.',
    'mcp.selection_required': 'Several connectors are named {server}: choose one in Claude.',
    'mcp.server_not_found': 'The connector {server} no longer exists: add it again in Claude (Settings, Connectors).',
    'mcp.server_unavailable': 'The connector {server} does not answer for now.',
    'mcp.not_in_manifest': 'This dashboard does not declare the tool {tool} of {server}: it must be published again with it.',
    'mcp.blocked_by_policy': 'Your organization does not allow the tool {tool} of {server} here.',
    'mcp.approval_required': 'Allow this dashboard to use {server} to see its figures.',
    'mcp.tool_error': 'The tool {tool} failed: {message}',
    'mcp.bad_request': 'The connector {server} refused the queries: {message}',
    'mcp.cancelled': 'The queries were cancelled.',
    'mcp.response_too_large': 'The answer of {server} is too large: fewer components, or more aggregated figures.',
    'mcp.rate_limited': 'Too many queries to {server}: try again in a moment.',
    'mcp.upstream_error': 'The connector {server} failed: {message}',
    'mcp.not_granted': 'This dashboard may not use your connectors here.',
    'mcp.capability_disabled': 'Connectors are turned off for this dashboard.',
    'mcp.capability_removed': 'Connectors are no longer available to this dashboard: open it again.',
    'mcp.transform_error': 'The answer of {tool} could not be read: is it the tool of the dashboards?',
    'mcp.held_export': 'Connectors do not run in this copy of the dashboard.',
    'mcp.consent_required': 'Allow this dashboard to use your connectors to see its figures.',
    'mcp.user_changed': 'The connected account changed: open the dashboard again.',
    // Download
    'download.button': 'Download',
    'download.as': 'Download as {format}',
    // The sandboxed frame of embedDashboard (its title, read by screen readers)
    'dashboard.title': 'Dashboard',
    // <tab-group>: the name of a tab whose section has no heading
    'tabs.tab': 'Tab {n}',
    // <period-filter>
    'period.label': 'Period',
    'period.custom': 'Custom',
    'period.start': 'Start',
    'period.end': 'End',
    'period.all': 'All time',
    'period.today': 'Today',
    'period.yesterday': 'Yesterday',
    'period.wtd': 'Week to date',
    'period.last_week': 'Last week',
    'period.mtd': 'Month to date',
    'period.last_month': 'Last month',
    'period.qtd': 'Quarter to date',
    'period.last_quarter': 'Last quarter',
    'period.ytd': 'Year to date',
    'period.last_year': 'Last year',
    'period.days': 'Last {n} days',
    'period.months': 'Last {n} months',
    // <value-filter>, <option-filter>
    'filter.all': 'All',
    'filter.print': '{label}: {value}',
    'filter.search': 'Search',
    'filter.no_value': 'No value available',
    'filter.no_match': 'No match',
    'filter.more': '{n} more: type to narrow',
    'filter.remove': 'Remove {value}',
    'filter.yes': 'Yes',
    'filter.no': 'No',
    'filter.contains': 'contains “{text}”',
    'filter.contains_placeholder': 'Contains…',
    'filter.clear': 'Clear',
    'filter.from': 'From',
    'filter.to': 'To',
    'filter.range_needs_bounds': 'type="range" needs min and max, or table to read them from the data',
    'filter.invalid_bounds': 'Invalid bounds: {bounds}',
    // <data-table>
    'table.search': 'Search',
    'table.search_label': 'Search the table',
    'table.pages': 'Pages',
    'table.previous_page': 'Previous page',
    'table.next_page': 'Next page',
    'table.range': '{from}–{to} of {total}',
    'table.no_match': 'No matching row',
    'table.total': 'Total',
    'table.search_cut': 'Search covers the first {n} rows',
    'table.columns_cut': '{shown} of {total} columns',
    'table.subtotals_cut': 'Subtotals also count the rows cut by limit',
    'table.open': 'Open',
    'table.close': 'Close',
    'table.row': 'Row',
    'table.subtotal': 'Subtotal',
    'table.sort': 'Sort by {column}',
    // Charts
    'chart.comparison': 'Previous period',
    'chart.total': 'Total',
    'chart.first_points': 'The first {n} points by {column}',
    'chart.of_first_step': 'of the first step',
    'chart.of_previous_step': 'of the step before',
    'chart.panels_cut': '{shown} of {total}',
    // <score-card>
    'scorecard.target': '{share} of target',
    'scorecard.target_named': '{share} of {label}',
    'scorecard.change': 'compared with the previous period',
    // The text alternative of a chart, read by screen readers
    'describe.bar-chart': 'Bar chart',
    'describe.line-chart': 'Line chart',
    'describe.area-chart': 'Area chart',
    'describe.pie-chart': 'Pie chart',
    'describe.doughnut-chart': 'Doughnut chart',
    'describe.scatter-chart': 'Scatter chart',
    'describe.histogram-chart': 'Histogram',
    'describe.heatmap-chart': 'Heatmap',
    'describe.funnel-chart': 'Funnel chart',
    'describe.waterfall-chart': 'Waterfall chart',
    'describe.chart': 'Chart',
    'describe.titled': '{type}: {title}',
    'describe.by': '{measures} by {dimension}',
    'describe.points': '{n} points',
    'describe.one_point': '1 point',
    'describe.series': '{n} series',
    'describe.lowest': 'lowest {value} ({label})',
    'describe.highest': 'highest {value} ({label})',
    'describe.first': 'first {value} ({label})',
    'describe.last': 'last {value} ({label})',
    'describe.total': 'total {value}',
    'describe.measure': '{measure}: {facts}',
    // <metrics-explorer>
    'explorer.no_names': 'Name the measures and dimensions to explore: measure="..." by="..."',
    'explorer.too_many': 'More than {n} values: this dimension cannot be excluded',
    'explorer.method.prev_period': 'Previous period',
    'explorer.method.yoy': 'Previous year',
    'explorer.method.mom': 'Previous month',
    'explorer.method.yoy_364': 'Same weekdays last year',
    'explorer.comparing': 'Comparing',
    'explorer.compare_with': 'Compare with',
    'explorer.compare_needs_period': 'Choose a period to compare',
    'explorer.compare_failed': 'The comparison is not available',
    'explorer.by': 'by',
    'explorer.grain.day': 'Day',
    'explorer.grain.week': 'Week',
    'explorer.grain.month': 'Month',
    'explorer.grain.quarter': 'Quarter',
    'explorer.grain.year': 'Year',
    'explorer.others': '+{n} more',
    'explorer.include': 'Include these values',
    'explorer.exclude': 'Exclude',
    'explorer.excluded': 'Exclude',
    'explorer.no_filters': 'No filters',
    'explorer.clear': 'Clear filters',
    'explorer.no_previous': 'no previous value',
    'explorer.no_change': 'no change',
    'explorer.chart_title': '{measure} by {grain}',
    'explorer.open_measure': 'Detail over time',
    'explorer.measures': 'Measures',
    'explorer.measure': 'Measure',
    'explorer.showing': 'Leaderboards of',
    'explorer.open_dimension': 'Every value of {dimension}',
    'explorer.sort': 'Sort by {label}',
    'explorer.share': 'Share of the total',
    'explorer.change': 'Change',
    'explorer.change_ratio': 'Change in percent',
    'explorer.previous_value': 'Previous period: {value}',
    'explorer.no_values': 'No available values',
    'explorer.expand': 'Expand table',
    'explorer.select': 'Filter on {value}',
    'explorer.unselect': 'Remove {value} from the filter',
    'explorer.all_dimensions': 'All dimensions',
    'explorer.all_measures': 'All measures',
    'explorer.search': 'Search the values of {dimension}',
    'explorer.select_all': 'Select all',
    'explorer.first_rows': 'The first {n} values: search to find the others',
    'explorer.total': 'Total',
    'explorer.previous': 'Previous period',
    'explorer.rows': 'Rows',
    // The outputs of a document (src/outputs/): an email, a card, a sheet, written once a week from the same tags
    'output.open': 'Open the dashboard',
    'output.data_at': 'Data at {date}',
    'output.key_figures': 'Key figures',
    'output.about': 'About',
    'output.week': 'Week of {start} to {end}',
    'output.range': '{start} to {end}',
    'output.week_short': 'week of {start}',
    'output.unavailable': 'Not available: {reason}',
    'output.rows_shown': '{shown} rows of {total}: the rest is in the dashboard',
    'output.default_selection': 'Preview of the default selection, as sent',
    'output.approximate': 'Approximate preview: check in {channel}',
    'output.title': 'Title',
    'output.period': 'Period',
    'output.selection': 'Selection',
    'output.rendered_at': 'Rendered at',
    'output.value': 'Value',
    'output.change': 'Change',
    'output.compared': 'Compared with',
    'output.sheet': 'Sheet',
    'output.contents': 'Contents',
    'output.total': 'Total',
    'output.messages': '{passes} passed, {simplified} simplified, {refused} refused',
    'output.size': '{size} of {limit}',
    'output.download': 'Download',
    'output.copy': 'Copy',
    'output.copied': 'Copied',
    'output.designer': 'Open in the official designer',
    'output.files': 'Files',
    'output.no_messages': 'Every component passes.',
    'output.rendering': 'Rendering',
    'output.not_rendered': 'Not rendered: fix the errors below.',
    'output.outputs': 'Outputs of this dashboard',
  },
  fr: {
    'state.loading': 'Chargement',
    'state.empty': 'Aucune donnée',
    'state.waiting_period': 'Choisissez une période pour voir les données',
    'state.waiting': 'Choisissez {label} pour voir les données',
    'badge.exploratory': 'Exploratoire',
    'badge.exploratory_title': 'Calculé à partir d\'une vue écrite pour ce tableau de bord, pas d\'une mesure certifiée',
    'error.timeout': 'Pas de réponse après {seconds} s',
    'error.refused': 'Le serveur a refusé les requêtes (HTTP {status})',
    'error.not_kept': 'Chiffres non conservés : le résultat {id} n\'est pas dans cette page.',
    'error.no_source': 'Aucune source de données : cette page n\'en nomme aucune (<source-table>, <source-api>...).',
    'error.view_unsupported': 'La vue {table} ne peut pas être lue : cette source ne prend pas en charge les vues (<source-view>).',
    'error.no_bins': 'Ce serveur ne calcule pas les intervalles : un histogramme a besoin d\'un moteur qui lit le champ bins de la requête et renvoie meta.bins.',
    'error.engine_start': 'Le moteur de données de cette page (DuckDB-WASM) n\'a pas pu démarrer : {reason}',
    'error.engine_claude': 'Un artefact Claude ne peut pas faire tourner DuckDB-WASM (<source-table>) : sa page n\'a pas le droit de télécharger le moteur. Lisez plutôt les chiffres par le connecteur MCP des tableaux de bord.',
    'error.engine_blocked': 'la page n\'a pas le droit de le télécharger (sa politique de sécurité, ou le réseau)',
    'error.engine_timeout': 'pas de réponse après {seconds} s (bloqué par la politique de sécurité de la page, ou par le réseau ?)',
    'error.download': 'Impossible de télécharger {url} : {reason}',
    'error.download_network': 'le serveur ne répond pas, ou n\'autorise pas cette page à lire le fichier (CORS)',
    'error.load_timeout': 'La table {name} a mis plus de {seconds} s à charger.',
    'mcp.connecting': 'Connexion à vos connecteurs…',
    'mcp.unavailable': 'Ouvrez ce tableau de bord dans claude.ai, avec le connecteur de ses chiffres, pour les voir.',
    'mcp.no_server': 'Aucun de vos connecteurs ne répond à {tool} : ajoutez le connecteur des tableaux de bord dans Claude (Paramètres, Connecteurs), et autorisez ce tableau de bord à l\'utiliser.',
    'mcp.allow': 'Autoriser',
    'mcp.retry': 'Réessayer',
    'mcp.unknown': 'Le connecteur {server} n\'a pas répondu aux requêtes : {message}',
    'mcp.needs_reauth': 'Reconnectez le connecteur {server} dans Claude (Paramètres, Connecteurs) pour voir les chiffres.',
    'mcp.server_not_connected': 'Ajoutez le connecteur {server} dans Claude (Paramètres, Connecteurs) pour voir les chiffres.',
    'mcp.selection_required': 'Plusieurs connecteurs s\'appellent {server} : choisissez-en un dans Claude.',
    'mcp.server_not_found': 'Le connecteur {server} n\'existe plus : ajoutez-le de nouveau dans Claude (Paramètres, Connecteurs).',
    'mcp.server_unavailable': 'Le connecteur {server} ne répond pas pour le moment.',
    'mcp.not_in_manifest': 'Ce tableau de bord ne déclare pas l\'outil {tool} de {server} : il doit être republié avec.',
    'mcp.blocked_by_policy': 'Votre organisation n\'autorise pas l\'outil {tool} de {server} ici.',
    'mcp.approval_required': 'Autorisez ce tableau de bord à utiliser {server} pour voir ses chiffres.',
    'mcp.tool_error': 'L\'outil {tool} a échoué : {message}',
    'mcp.bad_request': 'Le connecteur {server} a refusé les requêtes : {message}',
    'mcp.cancelled': 'Les requêtes ont été annulées.',
    'mcp.response_too_large': 'La réponse de {server} est trop grande : moins de composants, ou des chiffres plus agrégés.',
    'mcp.rate_limited': 'Trop de requêtes vers {server} : réessayez dans un instant.',
    'mcp.upstream_error': 'Le connecteur {server} a échoué : {message}',
    'mcp.not_granted': 'Ce tableau de bord ne peut pas utiliser vos connecteurs ici.',
    'mcp.capability_disabled': 'Les connecteurs sont désactivés pour ce tableau de bord.',
    'mcp.capability_removed': 'Les connecteurs ne sont plus disponibles pour ce tableau de bord : rouvrez-le.',
    'mcp.transform_error': 'La réponse de {tool} est illisible : est-ce bien l\'outil des tableaux de bord ?',
    'mcp.held_export': 'Les connecteurs ne s\'exécutent pas dans cette copie du tableau de bord.',
    'mcp.consent_required': 'Autorisez ce tableau de bord à utiliser vos connecteurs pour voir ses chiffres.',
    'mcp.user_changed': 'Le compte connecté a changé : rouvrez le tableau de bord.',
    'download.button': 'Télécharger',
    'download.as': 'Télécharger en {format}',
    'dashboard.title': 'Tableau de bord',
    'tabs.tab': 'Onglet {n}',
    'period.label': 'Période',
    'period.custom': 'Personnalisée',
    'period.start': 'Début',
    'period.end': 'Fin',
    'period.all': 'Toute la période',
    'period.today': 'Aujourd\'hui',
    'period.yesterday': 'Hier',
    'period.wtd': 'Semaine en cours',
    'period.last_week': 'Semaine dernière',
    'period.mtd': 'Mois en cours',
    'period.last_month': 'Mois dernier',
    'period.qtd': 'Trimestre en cours',
    'period.last_quarter': 'Trimestre dernier',
    'period.ytd': 'Année en cours',
    'period.last_year': 'Année dernière',
    'period.days': '{n} derniers jours',
    'period.months': '{n} derniers mois',
    'filter.all': 'Tous',
    'filter.print': '{label} : {value}',
    'filter.search': 'Rechercher',
    'filter.no_value': 'Aucune valeur disponible',
    'filter.no_match': 'Aucune valeur',
    'filter.more': '{n} autres : précisez la recherche',
    'filter.remove': 'Retirer {value}',
    'filter.yes': 'Oui',
    'filter.no': 'Non',
    'filter.contains': 'contient « {text} »',
    'filter.contains_placeholder': 'Contient…',
    'filter.clear': 'Effacer',
    'filter.from': 'De',
    'filter.to': 'À',
    'filter.range_needs_bounds': 'type="range" demande min et max, ou table pour les lire dans les données',
    'filter.invalid_bounds': 'Bornes invalides : {bounds}',
    'table.search': 'Rechercher',
    'table.search_label': 'Rechercher dans le tableau',
    'table.pages': 'Pages',
    'table.previous_page': 'Page précédente',
    'table.next_page': 'Page suivante',
    'table.range': '{from}–{to} sur {total}',
    'table.no_match': 'Aucune ligne ne correspond',
    'table.total': 'Total',
    'table.search_cut': 'La recherche porte sur les {n} premières lignes',
    'table.columns_cut': '{shown} colonnes sur {total}',
    'table.subtotals_cut': 'Les sous-totaux comptent aussi les lignes coupées par limit',
    'table.open': 'Ouvrir',
    'table.close': 'Fermer',
    'table.row': 'Ligne',
    'table.subtotal': 'Sous-total',
    'table.sort': 'Trier par {column}',
    'chart.comparison': 'Période précédente',
    'chart.total': 'Total',
    'chart.first_points': 'Les {n} premiers points par {column}',
    'chart.of_first_step': 'de la première étape',
    'chart.of_previous_step': 'de l\'étape précédente',
    'chart.panels_cut': '{shown} sur {total}',
    'scorecard.target': '{share} de l\'objectif',
    'scorecard.target_named': '{share} de {label}',
    'scorecard.change': 'par rapport à la période précédente',
    'describe.bar-chart': 'Graphique en barres',
    'describe.line-chart': 'Graphique en courbes',
    'describe.area-chart': 'Graphique en aires',
    'describe.pie-chart': 'Graphique en secteurs',
    'describe.doughnut-chart': 'Graphique en anneau',
    'describe.scatter-chart': 'Nuage de points',
    'describe.histogram-chart': 'Histogramme',
    'describe.heatmap-chart': 'Carte de chaleur',
    'describe.funnel-chart': 'Entonnoir',
    'describe.waterfall-chart': 'Graphique en cascade',
    'describe.chart': 'Graphique',
    'describe.titled': '{type} : {title}',
    'describe.by': '{measures} par {dimension}',
    'describe.points': '{n} points',
    'describe.one_point': '1 point',
    'describe.series': '{n} séries',
    'describe.lowest': 'minimum {value} ({label})',
    'describe.highest': 'maximum {value} ({label})',
    'describe.first': 'premier {value} ({label})',
    'describe.last': 'dernier {value} ({label})',
    'describe.total': 'total {value}',
    'describe.measure': '{measure} : {facts}',
    'explorer.no_names': 'Nommez les mesures et les dimensions à explorer : measure="..." by="..."',
    'explorer.too_many': 'Plus de {n} valeurs : cette dimension ne peut pas être exclue',
    'explorer.method.prev_period': 'Période précédente',
    'explorer.method.yoy': 'Année précédente',
    'explorer.method.mom': 'Mois précédent',
    'explorer.method.yoy_364': 'Mêmes jours l’an dernier',
    'explorer.comparing': 'Comparer',
    'explorer.compare_with': 'Comparer avec',
    'explorer.compare_needs_period': 'Choisissez une période pour comparer',
    'explorer.compare_failed': 'La comparaison n’est pas disponible',
    'explorer.by': 'par',
    'explorer.grain.day': 'Jour',
    'explorer.grain.week': 'Semaine',
    'explorer.grain.month': 'Mois',
    'explorer.grain.quarter': 'Trimestre',
    'explorer.grain.year': 'Année',
    'explorer.others': '+{n} autres',
    'explorer.include': 'Inclure ces valeurs',
    'explorer.exclude': 'Exclure',
    'explorer.excluded': 'Exclut',
    'explorer.no_filters': 'Aucun filtre',
    'explorer.clear': 'Effacer les filtres',
    'explorer.no_previous': 'pas de valeur précédente',
    'explorer.no_change': 'aucun changement',
    'explorer.chart_title': '{measure} par {grain}',
    'explorer.open_measure': 'Détail dans le temps',
    'explorer.measures': 'Mesures',
    'explorer.measure': 'Mesure',
    'explorer.showing': 'Classements de',
    'explorer.open_dimension': 'Toutes les valeurs de {dimension}',
    'explorer.sort': 'Trier par {label}',
    'explorer.share': 'Part du total',
    'explorer.change': 'Variation',
    'explorer.change_ratio': 'Variation en pourcentage',
    'explorer.previous_value': 'Période précédente : {value}',
    'explorer.no_values': 'Aucune valeur disponible',
    'explorer.expand': 'Voir toutes les valeurs',
    'explorer.select': 'Filtrer sur {value}',
    'explorer.unselect': 'Retirer {value} du filtre',
    'explorer.all_dimensions': 'Toutes les dimensions',
    'explorer.all_measures': 'Toutes les mesures',
    'explorer.search': 'Rechercher parmi les valeurs de {dimension}',
    'explorer.select_all': 'Tout sélectionner',
    'explorer.first_rows': 'Les {n} premières valeurs : recherchez pour trouver les autres',
    'explorer.total': 'Total',
    'explorer.previous': 'Période précédente',
    'explorer.rows': 'Lignes',
    'output.open': 'Ouvrir le tableau de bord',
    'output.data_at': 'Données au {date}',
    'output.key_figures': 'Chiffres clés',
    'output.about': 'À propos',
    'output.week': 'Semaine du {start} au {end}',
    'output.range': 'Du {start} au {end}',
    'output.week_short': 'semaine du {start}',
    'output.unavailable': 'Non disponible : {reason}',
    'output.rows_shown': '{shown} lignes sur {total} : la suite est dans le tableau de bord',
    'output.default_selection': 'Aperçu de la sélection par défaut, telle qu’envoyée',
    'output.approximate': 'Aperçu approximatif : vérifiez dans {channel}',
    'output.title': 'Titre',
    'output.period': 'Période',
    'output.selection': 'Sélection',
    'output.rendered_at': 'Rendu le',
    'output.value': 'Valeur',
    'output.change': 'Variation',
    'output.compared': 'Comparé à',
    'output.sheet': 'Feuille',
    'output.contents': 'Contenu',
    'output.total': 'Total',
    'output.messages': '{passes} conformes, {simplified} simplifiés, {refused} refusés',
    'output.size': '{size} sur {limit}',
    'output.download': 'Télécharger',
    'output.copy': 'Copier',
    'output.copied': 'Copié',
    'output.designer': 'Ouvrir dans l’outil officiel',
    'output.files': 'Fichiers',
    'output.no_messages': 'Tous les composants passent.',
    'output.rendering': 'Rendu en cours',
    'output.not_rendered': 'Non rendu : corrigez les erreurs ci-dessous.',
    'output.outputs': 'Sorties de ce tableau de bord',
  },
};

// The texts an app adds with setMessages: language -> { key: text }
const added = {};

// The event setMessages sends to the page: the components drawn already write their texts again
export const MESSAGES_EVENT = 'bic-messages';

// Adds or replaces texts of a language: setMessages('fr', { 'table.search': 'Chercher' }). A new language
// ('de') needs only the keys it changes: the others are in English. Components already drawn write theirs again.
export function setMessages(lang, messages) {
  const key = normalize(lang);
  if (!key || !messages || typeof messages !== 'object') {
    throw new TypeError('setMessages(lang, messages): a language such as "fr", and an object of texts');
  }
  added[key] = { ...added[key], ...Object.fromEntries(Object.entries(messages).filter(([, text]) => typeof text === 'string')) };
  const doc = globalThis.document;
  if (doc?.dispatchEvent && typeof CustomEvent === 'function') {
    doc.dispatchEvent(new CustomEvent(MESSAGES_EVENT, { detail: { lang: key } }));
  }
}

const normalize = (lang) => String(lang ?? '').trim().toLowerCase().replace(/_/g, '-');

// "fr-CA" -> ["fr-ca", "fr", "en"]
function chain(lang) {
  const parts = normalize(lang).split('-').filter(Boolean);
  const languages = parts.map((_, index) => parts.slice(0, parts.length - index).join('-'));
  return Array.from(new Set([...languages, 'en']));
}

// The texts given by the Host or the page, in `variables.messages`: { fr: { key: text } }
function givenMessages(lang) {
  const given = globalThis.dashboard?.variables?.messages;
  if (!given || typeof given !== 'object') {
    return undefined;
  }
  const found = Object.keys(given).find((name) => normalize(name) === lang);
  return found && given[found] && typeof given[found] === 'object' ? given[found] : undefined;
}

// The language of an element: its `lang`, or the one of a parent, or of the page; English when none says
export function languageOf(element) {
  const own = element?.closest?.('[lang]')?.getAttribute('lang');
  const page = globalThis.document?.documentElement?.lang;
  return (own || page || 'en').trim() || 'en';
}

// The locale of the numbers and the dates of an element: `variables.locale`, else its language
export function localeOf(element) {
  const locale = globalThis.dashboard?.variables?.locale;
  return typeof locale === 'string' && locale ? locale : languageOf(element);
}

// The text of `key` in `lang` (a language, "fr-CA", or an element), its {params} replaced. The key itself when
// no language has it.
export function msg(key, params = {}, lang) {
  const language = typeof lang === 'string' ? lang : languageOf(lang);
  let text;
  for (const candidate of chain(language)) {
    for (const source of [givenMessages(candidate), added[candidate], MESSAGES[candidate]]) {
      if (typeof source?.[key] === 'string') {
        text = source[key];
        break;
      }
    }
    if (text !== undefined) {
      break;
    }
  }
  return (text ?? key).replace(/\{(\w+)\}/g, (whole, name) => (params[name] === undefined || params[name] === null ? whole : String(params[name])));
}
