import 'package:material_ui/material_ui.dart';

import 'glass.dart';
import 'join.dart';
import 'native.dart';
import 'state.dart';

const kinds = {
  'rescue': (Icons.sos_rounded, 'उद्धार', 'Rescue'), 'medical': (Icons.medical_services_outlined, 'उपचार', 'Medical'), 'food': (Icons.restaurant_rounded, 'खाना', 'Food'),
  'water': (Icons.water_drop_outlined, 'पिउने पानी', 'Drinking water'), 'shelter': (Icons.holiday_village_outlined, 'त्रिपाल', 'Tarpaulin'), 'medicine': (Icons.medication_outlined, 'औषधि', 'Medicine'),
};

class HelpTab extends LiveTab {
  const HelpTab({super.key});
  @override
  Widget show(BuildContext context) {
    final list = app.help;
    return RefreshIndicator(
      onRefresh: app.refresh,
      child: ListView(padding: const EdgeInsets.fromLTRB(16, 10, 16, 130), children: [
        Text(app.t('के चाहियो?', 'What do you need?'), style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)), const SizedBox(height: 14),
        GridView.count(
          crossAxisCount: 2, shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), mainAxisSpacing: 12, crossAxisSpacing: 12, childAspectRatio: 1.5 / MediaQuery.textScalerOf(context).scale(1).clamp(1, 1.6),
          children: [for (final MapEntry(:key, value: (icon, ne, en)) in kinds.entries) Glass(
            color: key == 'rescue' || key == 'medical' ? Look.fill('danger').withValues(alpha: 0.94) : null, padding: const EdgeInsets.all(14),
            onTap: () => showModalBottomSheet<void>(context: context, isScrollControlled: true, useSafeArea: true, backgroundColor: Colors.transparent, builder: (_) => HelpForm(kind: key)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
              Icon(icon, size: 32, color: key == 'rescue' || key == 'medical' ? Colors.white : Look.of(context).accent),
              Text(app.t(ne, en), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: key == 'rescue' || key == 'medical' ? Colors.white : null)),
            ]),
          )],
        ),
        if (list.isNotEmpty) Heading(app.t('तपाईंका माग', 'Your requests')),
        for (final h in list) Padding(padding: const EdgeInsets.only(bottom: 12), child: HelpCard(h)),
      ]),
    );
  }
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
  Map<String, double>? place;
  bool finding = false, noPlace = false, busy = false;

  Future<void> _find() async {
    setState(() { finding = true; noPlace = false; });
    place = await Native.place();
    if (mounted) setState(() { finding = false; noPlace = place == null; });
  }

  Future<void> _send() async {
    setState(() => busy = true);
    final sent = await app.askHelp(kind: widget.kind, people: people, note: note.text.trim(), place: place);
    if (!mounted) return;
    final messenger = Navigator.of(context).context;
    Navigator.pop(context);
    if (messenger.mounted) tell(messenger, sent ? app.t('वडामा पुग्यो।', 'The ward has it.') : app.t('फोनमा सुरक्षित छ। नेटवर्क आएपछि आफैँ जान्छ।', 'Saved on this phone. It goes by itself when there is network.'));
  }

  @override
  Widget build(BuildContext context) {
    final look = Look.of(context);
    final (icon, ne, en) = kinds[widget.kind]!;
    final urgent = widget.kind == 'rescue' || widget.kind == 'medical';
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: Container(
        decoration: BoxDecoration(color: look.dark ? const Color(0xFF172631) : const Color(0xFFF4F9FC), borderRadius: const BorderRadius.vertical(top: Radius.circular(30))),
        child: SingleChildScrollView(
          padding: EdgeInsets.fromLTRB(20, 20, 20, 20 + MediaQuery.paddingOf(context).bottom),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
            Row(children: [Icon(icon, size: 32, color: look.risk(urgent ? 'danger' : 'info')), const SizedBox(width: 12), Expanded(child: Text(app.t(ne, en), style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800))), IconButton(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.close_rounded), tooltip: app.t('बन्द गर्नुहोस्', 'Close'))]),
            if (urgent) Padding(padding: const EdgeInsets.only(top: 10), child: OutlinedButton.icon(style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(52), foregroundColor: look.risk('danger')), onPressed: () => Native.dial(widget.kind == 'medical' ? '102' : '100'), icon: const Icon(Icons.call_rounded), label: Text(widget.kind == 'medical' ? app.t('एम्बुलेन्स 102 मा पनि फोन गर्नुहोस्', 'Also call an ambulance: 102') : app.t('प्रहरी 100 मा पनि फोन गर्नुहोस्', 'Also call the police: 100')))),
            const SizedBox(height: 14),
            Row(children: [
              Expanded(child: Text(app.t('कति जनालाई?', 'For how many people?'), style: const TextStyle(fontWeight: FontWeight.w700))),
              IconButton.filledTonal(onPressed: people > 1 ? () => setState(() => people--) : null, icon: const Icon(Icons.remove), tooltip: app.t('घटाउनुहोस्', 'Less')),
              SizedBox(width: 44, child: Text('$people', textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700))),
              IconButton.filledTonal(onPressed: people < 200 ? () => setState(() => people++) : null, icon: const Icon(Icons.add), tooltip: app.t('बढाउनुहोस्', 'More')),
            ]),
            const SizedBox(height: 12),
            TextField(controller: note, maxLength: 500, minLines: 2, maxLines: 4, decoration: fieldLook(context, app.t('केही भन्नु छ भने (चाहिँदैन पनि)', 'Anything to add (not needed)')).copyWith(counterText: '')),
            const SizedBox(height: 12),
            OutlinedButton.icon(style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(52), foregroundColor: place != null ? look.risk('normal') : look.accent), onPressed: finding ? null : _find, icon: Icon(place != null ? Icons.check_circle_rounded : Icons.my_location_rounded), label: Text(finding ? app.t('ठाउँ खोज्दैछ…', 'Finding your place…') : place != null ? app.t('ठाउँ थपियो', 'Place added') : app.t('म भएको ठाउँ पनि पठाउनुहोस्', 'Add where I am'))),
            if (noPlace) Padding(padding: const EdgeInsets.only(top: 6), child: Text(app.t('ठाउँ भेटिएन। यत्तिकै पठाउन सकिन्छ।', 'Your place was not found. You can send without it.'))),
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

  @override
  Widget build(BuildContext context) {
    final h = widget.h, look = Look.of(context), id = h['id'] as String, status = h['status'] as String;
    final (icon, ne, en) = kinds[h['kind']]!;
    final from = h['organisation'] != null ? '${h['organisation']}, ${h['qty']}' : h['handled_by'];
    final phone = (app.home?['ward'] as Json?)?['phone'] as String?;
    final (line, tone) = switch (status) {
      'waiting' => (app.t('पठाउन बाँकी। नेटवर्क आएपछि आफैँ जान्छ।', 'Not sent yet. It goes by itself when there is network.'), 'warning'),
      'new' => ((h['not_received'] as int) > 0 ? app.t('वडालाई फेरि भनियो। जवाफ पर्खिँदै।', 'The ward was told again. Waiting for an answer.') : app.t('वडामा पुग्यो। जवाफ पर्खिँदै।', 'The ward has it. Waiting for an answer.'), 'info'),
      'on_the_way' => (app.t('बाटोमा छ', 'On the way'), 'watch'), 'delivered' => (app.t('वडाले पुर्‍याइयो भन्छ। पाउनुभयो?', 'The ward says it was delivered. Did you get it?'), 'warning'),
      'received' => (app.t('तपाईंले पाएँ भन्नुभयो', 'You said you received it'), 'normal'), _ => (app.t('रद्द भयो', 'Cancelled'), 'info'),
    };
    return Glass(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Icon(icon, size: 28, color: look.risk(tone)), const SizedBox(width: 12), Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${app.t(ne, en)}, ${app.t('${h['people_count']} जना', '${h['people_count']} people')}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          Text(line, style: TextStyle(fontWeight: FontWeight.w600, color: look.risk(tone))), if (from != null) Text('$from'), Text(when(h['created_at'] as String), style: TextStyle(fontSize: 14, color: look.soft)),
        ]))]),
        if (status == 'on_the_way' || status == 'delivered') ...[const SizedBox(height: 12), BigButton(app.t('पाएँ', 'I received it'), icon: Icons.check_rounded, color: Look.fill('normal'), busy: busy, onPressed: () => _do(() => app.helpAnswer(id, true)))],
        if (status == 'delivered') TextButton(style: TextButton.styleFrom(minimumSize: const Size.fromHeight(50), foregroundColor: look.risk('danger')), onPressed: busy ? null : () => _do(() => app.helpAnswer(id, false)), child: Text(app.t('पाइनँ', 'It did not arrive'))),
        if (status == 'new') TextButton(style: TextButton.styleFrom(minimumSize: const Size.fromHeight(48)), onPressed: busy ? null : () => _do(() => app.cancelHelp(id)), child: Text(app.t('अब चाहिँदैन', 'Not needed any more'))),
        if (status == 'waiting' && phone != null) TextButton(style: TextButton.styleFrom(minimumSize: const Size.fromHeight(48)), onPressed: () => Native.sms(phone, 'Suniyo: ${(app.home!['me'] as Json)['name']}, ${app.name(app.home!['me'] as Json, 'area')}. $ne, ${h['people_count']} जना. ${h['note']}'), child: Text(app.t('SMS बाट पठाउनुहोस्', 'Send by SMS instead'))),
      ]),
    );
  }
}
