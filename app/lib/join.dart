import 'package:material_ui/material_ui.dart';

import 'glass.dart';
import 'state.dart';

const specials = {'child': ('5 वर्षमुनिको बच्चा', 'Child under 5'), 'elderly': ('ज्येष्ठ नागरिक', 'Elderly'), 'pregnant': ('गर्भवती', 'Pregnant'), 'disability': ('अपाङ्गता', 'Disability'), 'illness': ('दीर्घरोग', 'Long-term illness')};

InputDecoration fieldLook(BuildContext context, String label, {String? hint}) {
  final look = Look.of(context);
  OutlineInputBorder border(Color c, [double w = 1]) => OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide(color: c, width: w));
  return InputDecoration(labelText: label, helperText: hint, helperMaxLines: 3, filled: true, fillColor: look.field, border: border(look.line), enabledBorder: border(look.line), focusedBorder: border(look.accent, 2), contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16));
}

/// First screen: which ward, then who you are.
class JoinScreen extends StatefulWidget {
  const JoinScreen({super.key});
  @override
  State<JoinScreen> createState() => _JoinScreenState();
}

class _JoinScreenState extends State<JoinScreen> {
  final address = TextEditingController();
  bool busy = false;
  String? problem;

  @override
  void initState() {
    super.initState();
    if (app.server != null && app.config == null) WidgetsBinding.instance.addPostFrameCallback((_) => _run(app.loadConfig));
  }

  Future<void> _run(Future<void> Function() work) async {
    setState(() { busy = true; problem = null; });
    try { await work(); } catch (e) { problem = app.problem(e); }
    if (mounted) setState(() => busy = false);
  }

  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.fromLTRB(16, 12, 16, 32), keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
    children: [
      Align(alignment: Alignment.centerRight, child: TextButton(onPressed: () => app.setLanguage(app.language == 'ne' ? 'en' : 'ne'), child: Text(app.language == 'ne' ? 'English' : 'नेपाली'))),
      Text('सुनियो', style: Theme.of(context).textTheme.displaySmall?.copyWith(fontWeight: FontWeight.w800)),
      Text(app.t('बाढी आउनुअघि खबर, र चाहिँदा मद्दत।', 'A warning before the flood, and help when you need it.'), style: Theme.of(context).textTheme.titleMedium),
      const SizedBox(height: 18),
      if (app.config == null) Glass(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(busy ? app.t('वडासँग जोडिँदैछ…', 'Connecting to the ward…') : app.t('वडासँग जोड्नुहोस्', 'Connect to your ward'), style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: 6),
          Text(app.t('एप डाउनलोड गरेको पानामा फर्केर नम्बर 2 को बटन थिच्नुहोस्। वा वडाले दिएको ठेगाना यहाँ लेख्नुहोस्।', 'Go back to the page where you downloaded the app and press button 2. Or type the address the ward gave you.')),
          const SizedBox(height: 14),
          TextField(controller: address, keyboardType: TextInputType.url, autocorrect: false, decoration: fieldLook(context, app.t('वडाको ठेगाना', 'Address of the ward'))),
          if (problem != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(problem!, style: TextStyle(color: Look.of(context).risk('danger'), fontWeight: FontWeight.w600))),
          const SizedBox(height: 14),
          BigButton(app.t('जोड्नुहोस्', 'Connect'), busy: busy, onPressed: () => _run(() => address.text.trim().isEmpty && app.server != null ? app.loadConfig() : app.connect(address.text))),
        ]),
      ) else const ProfileForm(joining: true),
    ],
  );
}

class ProfileForm extends StatefulWidget {
  const ProfileForm({super.key, required this.joining});
  final bool joining;
  @override
  State<ProfileForm> createState() => _ProfileFormState();
}

class _ProfileFormState extends State<ProfileForm> {
  final Json? me = app.home?['me'] as Json?; // filled in again after a new address or a new phone
  late final name = TextEditingController(text: me?['name'] as String?);
  late final phone = TextEditingController(text: (me?['phone'] as String?)?.replaceFirst('+977', ''));
  final code = TextEditingController();
  final linkCode = TextEditingController();
  late String? ward = me?['ward_id'] as String?;
  late String? area = me?['area_id'] as String?;
  late int members = me?['members'] as int? ?? 4;
  late final special = {...?(me?['special'] as List?)?.cast<String>()};
  bool busy = false, codeSent = false, needLinkCode = false;
  String? problem;

  List<Json> get wards => ((app.config?['wards'] as List?) ?? []).cast<Json>();
  @override
  void initState() {
    super.initState();
    if (app.config == null) app.loadConfig().catchError((Object _) {});
  }

  Future<void> _save() async {
    if (name.text.trim().length < 2) return setState(() => problem = app.t('आफ्नो नाम लेख्नुहोस्।', 'Write your name.'));
    if (area == null) return setState(() => problem = app.t('आफ्नो टोल छान्नुहोस्।', 'Choose your tole.'));
    setState(() { busy = true; problem = null; });
    final form = {'name': name.text.trim(), 'ward_id': ward, 'area_id': area, 'members': members, 'special': special.toList()};
    try {
      if (!widget.joining) {
        await app.saveProfile(form);
        if (mounted) Navigator.pop(context);
        return;
      }
      if (app.config!['verify_phone'] == true && !codeSent) {
        await app.askCode(phone.text);
        codeSent = true;
      } else {
        await app.join({
          ...form,
          'phone': phone.text,
          if (codeSent) 'code': code.text.trim(),
          if (linkCode.text.trim().isNotEmpty) 'link_code': linkCode.text.trim(),
        });
      }
    } catch (e) {
      if (e is Problem && e.code == 'PHONE_ALREADY_REGISTERED') needLinkCode = true;
      problem = app.problem(e);
    }
    if (mounted) setState(() => busy = false);
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: app, builder: (context, _) {
    final list = wards;
    if (list.isEmpty) return Glass(child: Text(app.t('खुल्दैछ…', 'Loading…')));
    if (!list.any((w) => w['id'] == ward)) { ward = list.length == 1 ? list.first['id'] as String : null; }
    final areas = ((list.where((w) => w['id'] == ward).firstOrNull?['areas'] as List?) ?? []).cast<Json>();
    if (!areas.any((a) => a['id'] == area)) area = null;
    final bold = Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700);
    return Glass(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        TextField(controller: name, textCapitalization: TextCapitalization.words, autofillHints: const [AutofillHints.name], decoration: fieldLook(context, app.t('तपाईंको नाम', 'Your name'))),
        if (widget.joining) ...[
          const SizedBox(height: 12),
          TextField(controller: phone, enabled: !codeSent, keyboardType: TextInputType.phone, decoration: fieldLook(context, app.t('मोबाइल नम्बर', 'Mobile number'), hint: app.t('इन्टरनेट नभए यही नम्बरमा SMS वा फोन आउँछ।', 'When there is no internet, SMS or calls come to this number.'))),
        ],
        if (list.length > 1) ...[
          const SizedBox(height: 16), Text(app.t('तपाईंको वडा', 'Your ward'), style: bold), const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 8, children: [for (final w in list) Choice(app.name(w), on: ward == w['id'], onTap: () => setState(() { ward = w['id'] as String; area = null; }))]),
        ],
        if (ward != null) ...[
          const SizedBox(height: 16), Text(app.t('तपाईंको टोल', 'Your tole'), style: bold), const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 8, children: [for (final a in areas) Choice(app.name(a), on: area == a['id'], onTap: () => setState(() => area = a['id'] as String))]),
        ],
        const SizedBox(height: 16),
        Row(children: [
          Expanded(child: Text(app.t('घरमा कति जना?', 'How many at home?'), style: bold)),
          IconButton.filledTonal(onPressed: members > 1 ? () => setState(() => members--) : null, icon: const Icon(Icons.remove), tooltip: app.t('घटाउनुहोस्', 'Less')),
          SizedBox(width: 44, child: Text('$members', textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700))),
          IconButton.filledTonal(onPressed: members < 50 ? () => setState(() => members++) : null, icon: const Icon(Icons.add), tooltip: app.t('बढाउनुहोस्', 'More')),
        ]),
        const SizedBox(height: 16), Text(app.t('घरमा यी कोही छन्?', 'Is anyone at home…'), style: bold),
        Text(app.t('छन् भने मद्दत पहिला पुर्‍याउन सजिलो हुन्छ।', 'It helps the ward reach them first.'), style: TextStyle(color: Look.of(context).soft)), const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 8, children: [for (final MapEntry(:key, value: (ne, en)) in specials.entries) Choice(app.t(ne, en), on: special.contains(key), onTap: () => setState(() => special.contains(key) ? special.remove(key) : special.add(key)))]),
        if (codeSent) ...[const SizedBox(height: 16), TextField(controller: code, keyboardType: TextInputType.number, maxLength: 6, autofillHints: const [AutofillHints.oneTimeCode], decoration: fieldLook(context, app.t('SMS मा आएको कोड', 'Code from the SMS')))],
        if (needLinkCode) ...[const SizedBox(height: 16), TextField(controller: linkCode, keyboardType: TextInputType.number, maxLength: 6, decoration: fieldLook(context, app.t('वेब दर्ताको 6 अंकको लिङ्क कोड', '6-digit link code from web registration'), hint: app.t('वडा कार्यालयबाट पनि नयाँ कोड लिन सकिन्छ।', 'You can also ask your ward office for a new code.')))],
        if (problem != null) Padding(padding: const EdgeInsets.only(top: 14), child: Text(problem!, style: TextStyle(color: Look.of(context).risk('danger'), fontWeight: FontWeight.w600))),
        const SizedBox(height: 18),
        BigButton(!widget.joining ? app.t('राख्नुहोस्', 'Save') : app.config!['verify_phone'] == true && !codeSent ? app.t('कोड माग्नुहोस्', 'Send me a code') : app.t('सुरु गर्नुहोस्', 'Start'), busy: busy, onPressed: _save),
        if (widget.joining) Padding(padding: const EdgeInsets.only(top: 12), child: Text(app.t('यो जानकारी तपाईंको वडाले मात्र देख्छ। जुनसुकै बेला मेटाउन सकिन्छ।', 'Only your ward sees this. You can delete it at any time.'), style: TextStyle(fontSize: 14, color: Look.of(context).soft))),
      ]),
    );
  });
}
