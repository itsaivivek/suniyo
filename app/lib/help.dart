import 'package:material_ui/material_ui.dart';

import 'glass.dart';
import 'native.dart';
import 'state.dart';

const kinds = {
  'rescue': (Icons.sos_rounded, 'उद्धार', 'Rescue'), 'medical': (Icons.medical_services_outlined, 'उपचार', 'Medical'), 'food': (Icons.restaurant_rounded, 'खाना', 'Food'),
  'water': (Icons.water_drop_outlined, 'पिउने पानी', 'Drinking water'), 'shelter': (Icons.holiday_village_outlined, 'त्रिपाल', 'Tarpaulin'), 'medicine': (Icons.medication_outlined, 'औषधि', 'Medicine'),
};

class HelpTab extends LiveTab {
  const HelpTab({super.key});
  Widget _row(BuildContext context, IconData icon, String title, String? more, VoidCallback? onTap) => ListTile(minTileHeight: 54, contentPadding: const EdgeInsets.symmetric(horizontal: 10), leading: Icon(icon, color: Look.of(context).accent), title: Text(title, style: const TextStyle(fontWeight: FontWeight.w600)), subtitle: more == null ? null : Text(more), onTap: onTap, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)));
  void _ask(BuildContext context, String kind) {
    if (app.wardJoined) { showModalBottomSheet<void>(context: context, isScrollControlled: true, useSafeArea: true, backgroundColor: Colors.transparent, builder: (_) => HelpForm(kind: kind)); return; }
    // Nobody at the ward would read it. A phone call helps now.
    showDialog<void>(context: context, builder: (c) => AlertDialog(
      title: Text(app.t('फोन गर्नुहोस्', 'Please call')), content: Text(app.t('तपाईंको वडा कार्यालय अझै सुनियोमा जोडिएको छैन, त्यसैले एपबाट माग पुग्दैन।', 'Your ward office has not joined Suniyo yet, so a request in the app would not reach anyone.')),
      actions: [TextButton(onPressed: () => Navigator.pop(c), child: Text(app.t('बन्द गर्नुहोस्', 'Close'))), FilledButton.icon(style: FilledButton.styleFrom(backgroundColor: Look.fill('danger'), foregroundColor: Colors.white), onPressed: () => Native.dial(kind == 'medical' || kind == 'medicine' ? '102' : '100'), icon: const Icon(Icons.call_rounded), label: Text(kind == 'medical' || kind == 'medicine' ? app.t('एम्बुलेन्स 102', 'Ambulance 102') : app.t('प्रहरी 100', 'Police 100')))],
    ));
  }
  @override
  Widget show(BuildContext context) {
    final list = app.help, h = app.home!, phone = app.ward['phone'];
    final contacts = [if (phone != null) {'name_ne': 'वडा कार्यालय', 'name_en': 'Ward office', 'phone': phone}, ...((h['contacts'] as List?) ?? []).cast<Json>()], shelters = ((h['shelters'] as List?) ?? []).cast<Json>();
    return RefreshIndicator(
      onRefresh: app.refresh,
      child: ListView(padding: const EdgeInsets.fromLTRB(16, 10, 16, 130), children: [
        Text(app.t('के चाहियो?', 'What do you need?'), style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)), const SizedBox(height: 14),
        GridView(
          padding: EdgeInsets.zero, shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 2, mainAxisSpacing: 12, crossAxisSpacing: 12, mainAxisExtent: 70 + MediaQuery.textScalerOf(context).scale(52)),
          children: [for (final MapEntry(:key, value: (icon, ne, en)) in kinds.entries) Glass(
            color: key == 'rescue' || key == 'medical' ? Look.fill('danger').withValues(alpha: 0.94) : null, padding: const EdgeInsets.all(14),
            onTap: () => _ask(context, key),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
              Icon(icon, size: 32, color: key == 'rescue' || key == 'medical' ? Colors.white : Look.of(context).accent),
              Flexible(child: Text(app.t(ne, en), maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 18, height: 1.3, fontWeight: FontWeight.w700, color: key == 'rescue' || key == 'medical' ? Colors.white : null))),
            ]),
          )],
        ),
        if (list.isNotEmpty) Heading(app.t('तपाईंका माग', 'Your requests')),
        for (final h in list) Padding(padding: const EdgeInsets.only(bottom: 12), child: HelpCard(h, key: ValueKey(h['id']))),
        Heading(app.t('फोन गर्नुहोस्', 'Call')),
        Glass(padding: const EdgeInsets.all(8), child: Column(children: [for (final c in contacts) _row(context, Icons.call_rounded, app.name(c), '${c['phone']}', () => Native.dial('${c['phone']}'))])),
        if (shelters.isNotEmpty) ...[
          Heading(app.t('सुरक्षित ठाउँ', 'Safe places')),
          Glass(padding: const EdgeInsets.all(8), child: Column(children: [for (final s in shelters) _row(context, Icons.night_shelter_outlined, app.name(s), s['capacity'] == null ? null : app.t('${s['capacity']} जना अट्छ', 'Room for ${s['capacity']}'), s['lat'] == null ? null : () => Native.map((s['lat'] as num).toDouble(), (s['lng'] as num).toDouble(), app.name(s)))])),
        ],
      ]),
    );
  }
}

/// How exact a place is, and when it was measured.
String placeWords(Json p) {
  final m = (p['accuracy'] as num?)?.round() ?? 0, at = p['place_at'] as String?;
  final about = m >= 1000 ? app.t('करिब ${(m / 1000).toStringAsFixed(1)} किमि भित्र', 'within about ${(m / 1000).toStringAsFixed(1)} km') : app.t('करिब $m मिटर भित्र', 'within about $m m');
  return [if (m > 0) about, if (at != null) when(at)].join(', ');
}

class HelpForm extends StatefulWidget {
  const HelpForm({super.key, required this.kind});
  final String kind;
  @override
  State<HelpForm> createState() => _HelpFormState();
}

class _HelpFormState extends State<HelpForm> {
  late int people = (app.home?['me'] as Json?)?['members'] as int? ?? 1;
  final note = TextEditingController();
  Json? place;
  String? problem; // why there is no place: refused, off, none
  Future<Json?>? search; // still looking. Sending does not wait for it.
  bool busy = false;

  @override
  void initState() {
    super.initState();
    _find();
  }

  void _find() {
    problem = null;
    final mine = app.findPlace();
    final s = search = mine.then((p) => p['lat'] == null ? null : p);
    mine.then((p) {
      if (!mounted || search != s) return; // closed, or left out meanwhile
      setState(() { search = null; if (p['lat'] == null) { problem = p['problem'] as String; } else { place = p; } });
    });
  }

  Future<void> _send() async {
    setState(() => busy = true);
    final sent = await app.askHelp(kind: widget.kind, people: people, note: note.text.trim(), place: place, later: search);
    if (!mounted) return;
    final messenger = Navigator.of(context).context;
    Navigator.pop(context);
    if (messenger.mounted) tell(messenger, sent ? app.t('वडामा पुग्यो।', 'The ward has it.') : app.t('फोनमा सुरक्षित छ। नेटवर्क आएपछि आफैँ जान्छ।', 'Saved on this phone. It goes by itself when there is network.'));
  }

  /// Where the phone is now goes with the request, unless the person leaves it out.
  Widget _where(Look look) {
    final (icon, color, title, more) = place != null
        ? (Icons.my_location_rounded, look.risk('normal'), app.t('तपाईं अहिले भएको ठाउँ पनि जान्छ', 'Where you are now goes with it'), placeWords(place!))
        : search != null
            ? (Icons.location_searching_rounded, look.accent, app.t('तपाईंको ठाउँ खोज्दैछ…', 'Finding where you are…'), app.t('नपर्खी पठाउनुहोस्। भेटिएपछि ठाउँ आफैँ जान्छ।', 'Send without waiting. Your place follows when it is found.'))
            : (Icons.location_off_outlined, look.risk('warning'), app.t('तपाईंको ठाउँ जाँदैन', 'Your place is not sent'), switch (problem) {
                'refused' => app.t('सुनियोलाई ठाउँ हेर्ने अनुमति छैन।', 'Suniyo is not allowed to see your place.'),
                'off' => app.t('फोनको लोकेसन बन्द छ।', 'Location is off on this phone.'),
                'none' => app.t('ठाउँ भेटिएन। खुला ठाउँमा फेरि खोज्नुहोस्।', 'Your place was not found. Try again under the open sky.'),
                _ => app.t('वडाले टोलको नाम मात्र देख्छ।', 'The ward sees only the name of your tole.'),
              });
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [Icon(icon, color: color), const SizedBox(width: 12), Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(title, style: TextStyle(fontWeight: FontWeight.w700, color: color)), Text(more)]))]),
      Wrap(spacing: 8, children: [
        if (place != null || search != null) TextButton(style: TextButton.styleFrom(minimumSize: const Size(48, 48)), onPressed: () => setState(() { place = null; search = null; problem = null; }), child: Text(app.t('ठाउँ नपठाउनुहोस्', 'Do not send my place')))
        else TextButton(style: TextButton.styleFrom(minimumSize: const Size(48, 48)), onPressed: () => setState(_find), child: Text(app.t('ठाउँ खोज्नुहोस्', 'Find my place'))),
        if (problem == 'refused' || problem == 'off') TextButton(style: TextButton.styleFrom(minimumSize: const Size(48, 48)), onPressed: () => Native.allow('place_$problem'), child: Text(app.t('सेटिङ खोल्नुहोस्', 'Open settings'))),
      ]),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final look = Look.of(context);
    final (icon, ne, en) = kinds[widget.kind]!;
    final urgent = widget.kind == 'rescue' || widget.kind == 'medical';
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: Container(
        decoration: BoxDecoration(color: look.sheet, borderRadius: const BorderRadius.vertical(top: Radius.circular(30))),
        child: SingleChildScrollView(
          padding: EdgeInsets.fromLTRB(20, 20, 20, 20 + MediaQuery.paddingOf(context).bottom),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
            Row(children: [Icon(icon, size: 32, color: look.risk(urgent ? 'danger' : 'info')), const SizedBox(width: 12), Expanded(child: Text(app.t(ne, en), style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800))), IconButton(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.close_rounded), tooltip: app.t('बन्द गर्नुहोस्', 'Close'))]),
            if (urgent) Padding(padding: const EdgeInsets.only(top: 10), child: OutlinedButton.icon(style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(52), foregroundColor: look.risk('danger')), onPressed: () => Native.dial(widget.kind == 'medical' ? '102' : '100'), icon: const Icon(Icons.call_rounded), label: Text(widget.kind == 'medical' ? app.t('एम्बुलेन्स 102 मा पनि फोन गर्नुहोस्', 'Also call an ambulance: 102') : app.t('प्रहरी 100 मा पनि फोन गर्नुहोस्', 'Also call the police: 100')))),
            const SizedBox(height: 14),
            Counter(text: app.t('कति जनालाई?', 'For how many people?'), value: people, least: 1, most: 200, onChanged: (v) => setState(() => people = v)),
            const SizedBox(height: 12),
            TextField(controller: note, maxLength: 500, minLines: 2, maxLines: 4, decoration: fieldLook(context, app.t('केही भन्नु छ भने (चाहिँदैन पनि)', 'Anything to add (not needed)')).copyWith(counterText: '')),
            const SizedBox(height: 12),
            _where(look),
            const SizedBox(height: 16),
            BigButton(app.t('वडालाई पठाउनुहोस्', 'Send to the ward'), icon: Icons.send_rounded, busy: busy, color: urgent ? Look.fill('danger') : null, onPressed: _send),
          ]),
        ),
      ),
    );
  }
}

class HelpCard extends StatefulWidget {
  const HelpCard(this.h, {super.key});
  final Json h;
  @override
  State<HelpCard> createState() => _HelpCardState();
}

class _HelpCardState extends State<HelpCard> {
  bool busy = false;
  Future<void> _do(Future<void> Function() work) async {
    setState(() => busy = true);
    try { await work(); } catch (e) { if (mounted) tell(context, app.problem(e)); }
    if (mounted) setState(() => busy = false);
  }

  Future<void> _write() async {
    final words = TextEditingController();
    final text = await showDialog<String>(context: context, builder: (c) => AlertDialog(
      title: Text(app.t('वडालाई सन्देश', 'Message to the ward')), content: TextField(controller: words, autofocus: true, maxLength: 500, minLines: 2, maxLines: 5),
      actions: [TextButton(onPressed: () => Navigator.pop(c), child: Text(app.t('बन्द गर्नुहोस्', 'Close'))), FilledButton(onPressed: () => Navigator.pop(c, words.text.trim()), child: Text(app.t('पठाउनुहोस्', 'Send')))],
    ));
    if (text != null && text.isNotEmpty) await _do(() => app.writeToWard(widget.h['id'] as String, text));
  }

  Future<void> _place() async {
    final p = await app.findPlace();
    if (p['lat'] != null) return app.addPlace(widget.h['id'] as String, p);
    if (mounted) tell(context, app.t('ठाउँ भेटिएन। फोनको लोकेसन खोलेर फेरि गर्नुहोस्।', 'Your place was not found. Turn on location and try again.'));
  }

  @override
  Widget build(BuildContext context) {
    final h = widget.h, look = Look.of(context), id = h['id'] as String, status = h['status'] as String;
    final open = status == 'waiting' || status == 'new' || status == 'on_the_way';
    final (icon, ne, en) = kinds[h['kind']]!;
    final from = h['organisation'] != null ? '${h['organisation']}, ${h['qty']}' : h['handled_by'];
    final phone = (app.home?['ward'] as Json?)?['phone'] as String?;
    final (line, tone) = switch (status) {
      'waiting' => (app.t('पठाउन बाँकी। नेटवर्क आएपछि आफैँ जान्छ।', 'Not sent yet. It goes by itself when there is network.'), 'warning'),
      'new' => ((h['not_received'] as int) > 0 ? app.t('वडालाई फेरि भनियो। जवाफ पर्खिँदै।', 'The ward was told again. Waiting for an answer.') : h['acknowledged_at'] != null ? app.t('वडाले हेर्‍यो, व्यवस्था गर्दैछ।', 'The ward has read it and is arranging it.') : app.t('वडामा पुग्यो। जवाफ पर्खिँदै।', 'The ward has it. Waiting for an answer.'), h['acknowledged_at'] != null ? 'normal' : 'info'),
      'on_the_way' => (app.t('बाटोमा छ', 'On the way'), 'watch'), 'delivered' => (app.t('वडाले पुर्‍याइयो भन्छ। पाउनुभयो?', 'The ward says it was delivered. Did you get it?'), 'warning'),
      'received' => (app.t('तपाईंले पाएँ भन्नुभयो', 'You said you received it'), 'normal'), _ => (app.t('रद्द भयो', 'Cancelled'), 'info'),
    };
    return Glass(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Icon(icon, size: 28, color: look.risk(tone)), const SizedBox(width: 12), Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${app.t(ne, en)}, ${app.t('${h['people_count']} जना', '${h['people_count']} people')}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          Text(line, style: TextStyle(fontWeight: FontWeight.w600, color: look.risk(tone))), if (from != null) Text('$from'), Text(when(h['created_at'] as String), style: TextStyle(fontSize: 14, color: look.soft)),
          if (open) Text(h['lat'] == null ? app.t('तपाईं भएको ठाउँ गएको छैन', 'Without the place where you are') : '${app.t('ठाउँ सहित', 'With your place')}: ${placeWords(h)}', style: TextStyle(fontSize: 14, color: look.soft)),
        ]))]),
        for (final m in ((h['messages'] as List?) ?? []).cast<Json>()) Align(alignment: m['from_ward'] == true ? Alignment.centerLeft : Alignment.centerRight, child: Container(
          margin: const EdgeInsets.only(top: 8), padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8), constraints: const BoxConstraints(maxWidth: 290),
          decoration: BoxDecoration(color: m['from_ward'] == true ? look.field : Look.fill('info'), borderRadius: BorderRadius.circular(18)),
          child: Text('${m['from_ward'] == true ? app.t('वडा', 'Ward') : app.t('तपाईं', 'You')}: ${m['body']}', style: TextStyle(color: m['from_ward'] == true ? look.ink : Colors.white)),
        )),
        if (status != 'waiting' && status != 'cancelled' && status != 'received') TextButton.icon(style: TextButton.styleFrom(minimumSize: const Size.fromHeight(48)), onPressed: busy ? null : _write, icon: const Icon(Icons.chat_bubble_outline_rounded), label: Text(app.t('वडालाई लेख्नुहोस्', 'Write to the ward'))),
        if (status == 'on_the_way' || status == 'delivered') ...[const SizedBox(height: 12), BigButton(app.t('पाएँ', 'I received it'), icon: Icons.check_rounded, color: Look.fill('normal'), busy: busy, onPressed: () => _do(() => app.helpAnswer(id, true)))],
        if (status == 'delivered') TextButton(style: TextButton.styleFrom(minimumSize: const Size.fromHeight(50), foregroundColor: look.risk('danger')), onPressed: busy ? null : () => _do(() => app.helpAnswer(id, false)), child: Text(app.t('पाइनँ', 'It did not arrive'))),
        if (open) TextButton.icon(style: TextButton.styleFrom(minimumSize: const Size.fromHeight(48)), onPressed: busy ? null : () => _do(_place), icon: const Icon(Icons.my_location_rounded), label: Text(busy ? app.t('खोज्दैछ…', 'Finding…') : app.t('म अहिले भएको ठाउँ पठाउनुहोस्', 'Send where I am now'))),
        if (status == 'new') TextButton(style: TextButton.styleFrom(minimumSize: const Size.fromHeight(48)), onPressed: busy ? null : () => _do(() => app.cancelHelp(id)), child: Text(app.t('अब चाहिँदैन', 'Not needed any more'))),
        if (status == 'waiting' && phone != null) TextButton(style: TextButton.styleFrom(minimumSize: const Size.fromHeight(48)), onPressed: () => Native.sms(phone, 'Suniyo: ${(app.home!['me'] as Json)['name']}, ${app.name(app.home!['me'] as Json, 'area')}. $ne, ${h['people_count']} जना. ${h['note']}${h['lat'] == null ? '' : ' https://osm.org/?mlat=${(h['lat'] as num).toStringAsFixed(5)}&mlon=${(h['lng'] as num).toStringAsFixed(5)}'}'), child: Text(app.t('SMS बाट पठाउनुहोस्', 'Send by SMS instead'))),
      ]),
    );
  }
}
