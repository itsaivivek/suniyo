import 'package:material_ui/material_ui.dart';

import 'glass.dart';
import 'state.dart';

/// Where somebody lives, for all of Nepal: province, district, municipality, ward, tole.
class PlaceChoice {
  Json? province, district, municipality;
  int? ward;
  String? area; // a tole from the ward's list
  final tole = TextEditingController(); // typed, where there is no list

  /// Null while something is missing.
  Json? get value => municipality == null || ward == null ? null : {'municipality_id': municipality!['id'], 'ward_number': ward, 'area_id': area, 'tole': area == null ? tole.text.trim() : ''};
}

class PlacePicker extends StatefulWidget {
  const PlacePicker(this.choice, {super.key});
  final PlaceChoice choice;
  @override
  State<PlacePicker> createState() => _PlacePickerState();
}

class _PlacePickerState extends State<PlacePicker> {
  PlaceChoice get c => widget.choice;
  List<Json> toles = [];
  bool joined = true, typing = false, finding = false;
  String? problem;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => problem = null);
    try {
      await app.loadPlaces();
      final place = app.home?['place'] as Json?;
      if (c.municipality == null && place != null) {
        _set(place, app.ward['ward_number'] as int?);
        c.area = app.me['area_id'] as String?;
        c.tole.text = '${app.me['tole'] ?? ''}';
      }
      await _loadToles();
    } catch (e) { problem = app.problem(e); }
    if (mounted) setState(() {});
  }

  void _set(Json place, int? ward) {
    c.province = app.places!.where((p) => p['id'] == place['province']['id']).firstOrNull;
    c.district = _of(c.province, 'districts').where((d) => d['id'] == place['district']['id']).firstOrNull;
    c.municipality = _of(c.district, 'municipalities').where((m) => m['id'] == place['municipality']['id']).firstOrNull;
    c.ward = ward;
  }

  List<Json> _of(Json? x, String key) => ((x?[key] as List?) ?? []).cast<Json>();

  Future<void> _loadToles() async {
    final m = c.municipality, w = c.ward;
    if (m == null || w == null) return;
    try {
      final answer = await app.toles(m['id'] as int, w);
      if (!mounted || c.municipality != m || c.ward != w) return;
      setState(() {
        toles = (answer['areas'] as List).cast<Json>();
        joined = answer['joined'] as bool;
        if (!toles.any((t) => t['id'] == c.area)) c.area = null;
        typing = toles.isEmpty || (c.area == null && c.tole.text.isNotEmpty);
      });
    } on Problem { if (mounted) setState(() { toles = []; typing = true; }); }
  }

  Future<void> _here() async {
    setState(() { finding = true; problem = null; });
    final at = await app.findPlace();
    try {
      if (at['lat'] == null) {
        problem = app.t('ठाउँ भेटिएन। तलबाट छान्नुहोस्।', 'Your place was not found. Choose below.');
      } else {
        final near = await app.nearestPlace(at);
        _set(near, near['ward_number'] as int);
        c.area = null;
        await _loadToles();
      }
    } catch (e) { problem = app.problem(e); }
    if (mounted) setState(() => finding = false);
  }

  Future<void> _choose(String title, List<Json> list, void Function(Json) done) async {
    final x = await showModalBottomSheet<Json>(context: context, isScrollControlled: true, useSafeArea: true, backgroundColor: Colors.transparent, builder: (_) => _ChooseSheet(title: title, list: list));
    if (x == null || !mounted) return;
    setState(() { done(x); c.area = null; toles = []; });
    await _loadToles();
  }

  Widget _row(String label, String? value, VoidCallback? onTap) {
    final look = Look.of(context);
    return Padding(padding: const EdgeInsets.only(top: 10), child: Material(
      color: look.field, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: BorderSide(color: look.line)), clipBehavior: Clip.antiAlias,
      child: ListTile(
        enabled: onTap != null, onTap: onTap, trailing: const Icon(Icons.expand_more_rounded), minTileHeight: 58,
        title: Text(value ?? label, style: TextStyle(fontSize: 17, fontWeight: value == null ? FontWeight.w500 : FontWeight.w700)), subtitle: value == null ? null : Text(label),
      ),
    ));
  }

  @override
  Widget build(BuildContext context) => Live((context) {
    final look = Look.of(context);
    if (app.places == null) {
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (problem == null) const Padding(padding: EdgeInsets.all(20), child: Center(child: CircularProgressIndicator())) else ...[ProblemText(problem), const SizedBox(height: 10), BigButton(app.t('फेरि गर्नुहोस्', 'Try again'), icon: Icons.refresh_rounded, onPressed: _load)],
      ]);
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      OutlinedButton.icon(
        style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(54), foregroundColor: look.accent, side: BorderSide(color: look.accent), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16))),
        onPressed: finding ? null : _here, icon: finding ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.my_location_rounded),
        label: Text(finding ? app.t('खोज्दैछ…', 'Finding…') : app.t('म अहिले घरमै छु, आफैँ खोज्नुहोस्', 'I am at home now, find it for me')),
      ),
      ProblemText(problem),
      _row(app.t('प्रदेश', 'Province'), c.province == null ? null : app.name(c.province), () => _choose(app.t('प्रदेश', 'Province'), app.places!, (x) { c..province = x..district = null..municipality = null..ward = null; })),
      _row(app.t('जिल्ला', 'District'), c.district == null ? null : app.name(c.district), c.province == null ? null : () => _choose(app.t('जिल्ला', 'District'), _of(c.province, 'districts'), (x) { c..district = x..municipality = null..ward = null; })),
      _row(app.t('नगरपालिका वा गाउँपालिका', 'Municipality'), c.municipality == null ? null : app.name(c.municipality), c.district == null ? null : () => _choose(app.t('नगरपालिका वा गाउँपालिका', 'Municipality'), _of(c.district, 'municipalities'), (x) { c..municipality = x..ward = null; })),
      _row(app.t('वडा नम्बर', 'Ward number'), c.ward == null ? null : app.t('वडा ${c.ward}', 'Ward ${c.ward}'), c.municipality == null ? null
          : () => _choose(app.t('वडा नम्बर', 'Ward number'), [for (final n in c.municipality!['wards'] as List) {'id': n, 'name_ne': 'वडा $n', 'name_en': 'Ward $n'}], (x) => c.ward = x['id'] as int)),
      if (c.ward != null) ...[
        if (toles.isNotEmpty) ...[
          const SizedBox(height: 16), Text(app.t('तपाईंको टोल', 'Your tole'), style: const TextStyle(fontWeight: FontWeight.w700)), const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final t in toles) Choice(app.name(t), on: c.area == t['id'], onTap: () => setState(() { c.area = t['id'] as String; typing = false; })),
            Choice(app.t('अर्को', 'Other'), on: typing, onTap: () => setState(() { c.area = null; typing = true; })),
          ]),
        ],
        if (typing) Padding(padding: const EdgeInsets.only(top: 12), child: TextField(controller: c.tole, maxLength: 80, decoration: fieldLook(context, app.t('टोल वा गाउँको नाम', 'Name of your tole or village')).copyWith(counterText: ''))),
        if (!joined) Padding(padding: const EdgeInsets.only(top: 12), child: Text(app.t('यो वडा कार्यालय अझै सुनियोमा जोडिएको छैन। नदी र वर्षाको खबर भने अहिले नै आउँछ।', 'This ward office has not joined Suniyo yet. River and rain news works already.'), style: TextStyle(color: look.soft))),
      ],
    ]);
  });
}

class _ChooseSheet extends StatefulWidget {
  const _ChooseSheet({required this.title, required this.list});
  final String title;
  final List<Json> list;
  @override
  State<_ChooseSheet> createState() => _ChooseSheetState();
}

class _ChooseSheetState extends State<_ChooseSheet> {
  String q = '';
  @override
  Widget build(BuildContext context) {
    final look = Look.of(context);
    final found = widget.list.where((x) => '${x['name_ne']} ${x['name_en']}'.toLowerCase().contains(q.toLowerCase())).toList();
    return Container(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.82), padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      decoration: BoxDecoration(color: look.sheet, borderRadius: const BorderRadius.vertical(top: Radius.circular(30))),
      child: Material(type: MaterialType.transparency, child: Column(mainAxisSize: MainAxisSize.min, children: [
        Padding(padding: const EdgeInsets.fromLTRB(22, 18, 10, 6), child: Row(children: [Expanded(child: Text(widget.title, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800))), IconButton(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.close_rounded), tooltip: app.t('बन्द गर्नुहोस्', 'Close'))])),
        if (widget.list.length > 10) Padding(padding: const EdgeInsets.fromLTRB(18, 0, 18, 8), child: TextField(onChanged: (v) => setState(() => q = v), decoration: fieldLook(context, app.t('खोज्नुहोस्', 'Search'), icon: Icons.search_rounded))),
        Flexible(child: ListView.builder(shrinkWrap: true, padding: EdgeInsets.fromLTRB(10, 0, 10, 16 + MediaQuery.paddingOf(context).bottom), itemCount: found.length, itemBuilder: (context, i) => ListTile(
          minTileHeight: 54, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)), title: Text(app.name(found[i]), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600)), onTap: () => Navigator.pop(context, found[i])))),
      ])),
    );
  }
}
