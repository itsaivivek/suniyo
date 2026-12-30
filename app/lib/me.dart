import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';

import 'glass.dart';
import 'native.dart';
import 'place.dart';
import 'state.dart';
import 'update.dart';

const specials = {'child': ('5 वर्षमुनिको बच्चा', 'Child under 5'), 'elderly': ('ज्येष्ठ नागरिक', 'Elderly'), 'pregnant': ('गर्भवती', 'Pregnant'), 'disability': ('अपाङ्गता', 'Disability'), 'illness': ('दीर्घरोग', 'Long-term illness')};

/// The state of the identity check: words, icon and tone.
(String, String, IconData, String) kycWords() => switch (app.me['verification_status']) {
  'verified' => (app.t('परिचय प्रमाणित', 'Identity verified'), app.t('वडाले तपाईंलाई प्रमाणित गर्‍यो।', 'Your ward has verified you.'), Icons.verified_rounded, 'normal'),
  'pending' => (app.t('जाँच हुँदैछ', 'Being checked'), app.wardJoined ? app.t('वडाले तपाईंको कागजात हेर्दैछ।', 'Your ward is looking at your papers.') : app.t('वडा कार्यालय सुनियोमा जोडिएपछि जाँच हुन्छ।', 'Checked when your ward office joins Suniyo.'), Icons.hourglass_top_rounded, 'watch'),
  'rejected' => (app.t('फेरि पठाउनुहोस्', 'Send it again'), '${app.me['verification_note'] ?? app.t('फोटो प्रस्ट भएन।', 'The photo was not clear.')}', Icons.error_outline_rounded, 'danger'),
  _ => (app.t('परिचय प्रमाणित गर्नुहोस्', 'Verify your identity'), app.t('नागरिकता वा राष्ट्रिय परिचयपत्रको फोटो चाहिन्छ।', 'You need a photo of your citizenship or national ID.'), Icons.badge_outlined, 'info'),
};
void openKyc(BuildContext context) { if (app.me['verification_status'] != 'verified') openSub(context, const KycPage()); }

class Face extends StatelessWidget {
  const Face({super.key, this.size = 92});
  final double size;
  @override
  Widget build(BuildContext context) => Live((context) {
    final look = Look.of(context), n = '${app.me['name'] ?? ''}'.trim();
    return Container(
      width: size, height: size, alignment: Alignment.center, clipBehavior: Clip.antiAlias, decoration: BoxDecoration(shape: BoxShape.circle, color: Look.fill('info'), border: Border.all(color: look.edge, width: 2)),
      child: app.photo == null ? Text(n.isEmpty ? '?' : n.characters.first.toUpperCase(), style: TextStyle(fontSize: size * 0.42, fontWeight: FontWeight.w700, color: Colors.white)) : Image.memory(app.photo!, width: size, height: size, fit: BoxFit.cover, gaplessPlayback: true),
    );
  });
}

/// Camera or gallery, in big words.
Future<Uint8List?> askPhoto(BuildContext context, {int size = 1600}) async {
  FocusManager.instance.primaryFocus?.unfocus(); // or the keyboard comes back after the camera
  final camera = await showModalBottomSheet<bool>(context: context, backgroundColor: Look.of(context).sheet, showDragHandle: true, builder: (c) => SafeArea(child: Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 20), child: Column(mainAxisSize: MainAxisSize.min, children: [
    BigButton(app.t('फोटो खिच्नुहोस्', 'Take a photo'), icon: Icons.photo_camera_rounded, onPressed: () => Navigator.pop(c, true)), const SizedBox(height: 12),
    BigButton(app.t('फोनको फोटोबाट छान्नुहोस्', 'Choose from the phone'), icon: Icons.photo_library_rounded, color: Look.fill('normal'), onPressed: () => Navigator.pop(c, false)),
  ]))));
  return camera == null ? null : Native.photo(camera: camera, size: size);
}

class MeTab extends LiveTab {
  const MeTab({super.key});

  @override
  Widget show(BuildContext context) {
    final look = Look.of(context), me = app.me, text = Theme.of(context).textTheme;
    final (kycTitle, kycMore, kycIcon, kycTone) = kycWords();
    final help = app.help, alerts = (app.home!['alerts'] as List).cast<Json>(), home = ((me['household'] as List?) ?? []).cast<Json>();
    Widget row(IconData icon, String title, {String? more, VoidCallback? onTap, Color? color, Widget? end}) => ListTile(minTileHeight: 56, contentPadding: const EdgeInsets.symmetric(horizontal: 10), leading: Icon(icon, color: color ?? look.accent, size: 26), title: Text(title, style: TextStyle(fontWeight: FontWeight.w600, color: color)), subtitle: more == null ? null : Text(more), trailing: end ?? (onTap == null ? null : Icon(Icons.chevron_right_rounded, color: look.soft)), onTap: onTap, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)));
    const pad = EdgeInsets.all(8);
    Widget count(int n, String label, IconData icon) => Expanded(child: Glass(padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 6), child: Column(children: [Icon(icon, color: look.accent), Text('$n', style: text.headlineSmall?.copyWith(fontWeight: FontWeight.w800)), Text(label, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, height: 1.25))])));
    return RefreshIndicator(onRefresh: app.refresh, child: ListView(padding: const EdgeInsets.fromLTRB(16, 10, 16, 130), children: [
      Glass(padding: const EdgeInsets.all(20), child: Row(children: [
        Semantics(button: true, label: app.t('फोटो बदल्नुहोस्', 'Change the photo'), child: GestureDetector(onTap: () => _photo(context), child: Stack(clipBehavior: Clip.none, children: [
          const Face(), Positioned(right: -4, bottom: -2, child: Container(padding: const EdgeInsets.all(7), decoration: BoxDecoration(shape: BoxShape.circle, color: Look.fill('normal'), border: Border.all(color: look.sheet, width: 2)), child: const Icon(Icons.photo_camera_rounded, size: 17, color: Colors.white))),
        ]))),
        const SizedBox(width: 18),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${me['name']}', style: text.titleLarge?.copyWith(fontWeight: FontWeight.w800)), Text(app.address, style: TextStyle(color: look.soft)), const SizedBox(height: 8),
          Container(padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5), decoration: BoxDecoration(color: Look.fill(kycTone), borderRadius: BorderRadius.circular(20)), child: Row(mainAxisSize: MainAxisSize.min, children: [Icon(kycIcon, size: 17, color: Colors.white), const SizedBox(width: 6), Flexible(child: Text(me['verification_status'] == 'unverified' ? app.t('प्रमाणित छैन', 'Not verified') : kycTitle, style: const TextStyle(fontSize: 14, color: Colors.white, fontWeight: FontWeight.w700)))])),
        ])),
      ])),
      const SizedBox(height: 12),
      IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        count(help.length, app.t('मद्दत माग्नुभयो', 'Asked for help'), Icons.volunteer_activism_outlined), const SizedBox(width: 10),
        count(help.where((h) => h['status'] == 'received').length, app.t('मद्दत पाउनुभयो', 'Help received'), Icons.task_alt_rounded), const SizedBox(width: 10),
        count(alerts.length, app.t('सूचना आयो', 'Alerts received'), Icons.notifications_none_rounded),
      ])),
      Heading(app.t('मेरो विवरण', 'About me')),
      Glass(padding: pad, child: Column(children: [
        row(kycIcon, kycTitle, more: me['verification_status'] == 'verified' && me['id_end'] != null ? '$kycMore  ••••${me['id_end']}' : kycMore, color: me['verification_status'] == 'unverified' ? null : look.risk(kycTone), onTap: me['verification_status'] == 'verified' ? null : () => openKyc(context)),
        row(Icons.person_outline_rounded, app.t('नाम र इमेल', 'Name and email'), more: ['${me['phone']}', if (me['email'] != null) '${me['email']}'].join('\n'), onTap: () => openSub(context, const _NamePage())),
        row(Icons.place_outlined, app.t('मेरो घरको ठाउँ', 'Where I live'), more: app.address, onTap: () => openSub(context, const _PlacePage())),
        row(Icons.family_restroom_rounded, app.t('घरमा को को छन्?', 'Who lives at home?'), more: [app.t('${me['members']} जना', me['members'] == 1 ? '1 person' : '${me['members']} people'), if (home.isNotEmpty) home.map((p) => p['name']).join(', ')].join(': '), onTap: () => openSub(context, const HouseholdPage())),
        row(Icons.lock_outline_rounded, me['has_password'] == false ? app.t('पासवर्ड राख्नुहोस्', 'Set a password') : app.t('पासवर्ड बदल्नुहोस्', 'Change the password'), more: me['has_password'] == false ? app.t('अर्को फोनमा पनि आफ्नो खाता खोल्न', 'So you can open your account on another phone') : null, onTap: () => openSub(context, const _PasswordPage())),
      ])),
      Heading(app.t('भाषा र रूप', 'Language and look')),
      Glass(padding: const EdgeInsets.all(14), child: Column(children: [
        Switcher(value: app.language, options: const [('ne', null, 'नेपाली'), ('en', null, 'English')], onChanged: app.setLanguage), const SizedBox(height: 12),
        Switcher(value: app.theme, options: [('light', Icons.light_mode_rounded, app.t('दिन', 'Light')), ('dark', Icons.dark_mode_rounded, app.t('रात', 'Night')), ('system', Icons.phone_android_rounded, app.t('फोन जस्तै', 'As phone'))], onChanged: app.setTheme),
      ])),
      Heading(app.t('यो एप', 'This app')),
      if (app.update != null) const Padding(padding: EdgeInsets.only(bottom: 12), child: UpdateCard(later: false)),
      Glass(padding: pad, child: Column(children: [
        row(Icons.campaign_outlined, app.t('साइरन कस्तो सुनिन्छ?', 'How does the siren sound?'), more: app.t('5 सेकेन्ड बज्छ', 'Plays for 5 seconds'), onTap: Native.test, end: const SizedBox()),
        if (app.update == null) row(Icons.check_circle_outline_rounded, app.t('एप नयाँ नै छ', 'The app is up to date'), more: app.version),
        row(Icons.logout_rounded, app.t('बाहिर निस्कनुहोस्', 'Sign out'), onTap: () => _leave(context, false)),
        row(Icons.delete_outline_rounded, app.t('मेरो खाता मेटाउनुहोस्', 'Delete my account'), color: look.risk('danger'), onTap: () => _leave(context, true)),
      ])),
    ]));
  }

  Future<void> _photo(BuildContext context) async {
    final jpeg = await askPhoto(context, size: 512);
    if (jpeg == null) return;
    try { await app.savePhoto(jpeg); } catch (e) { if (context.mounted) tell(context, app.problem(e)); }
  }

  Future<void> _leave(BuildContext context, bool delete) async {
    final yes = await showDialog<bool>(context: context, builder: (c) => AlertDialog(
      title: Text(delete ? app.t('सबै मेटाउने?', 'Delete everything?') : app.t('बाहिर निस्कने?', 'Sign out?')),
      content: Text(delete ? app.t('तपाईंको नाम, नम्बर, कागजात र मागहरू मेटिन्छन्। यो फोनमा सूचना आउन बन्द हुन्छ।', 'Your name, number, papers and requests are deleted. Alerts stop coming to this phone.') : app.t('फेरि लगइन नगरेसम्म यो फोनमा बाढीको सूचना आउँदैन।', 'Until you sign in again, no flood alerts come to this phone.')),
      actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: Text(app.t('होइन', 'No'))), FilledButton(style: FilledButton.styleFrom(backgroundColor: Look.fill('danger'), foregroundColor: Colors.white), onPressed: () => Navigator.pop(c, true), child: Text(delete ? app.t('मेटाउनुहोस्', 'Delete') : app.t('निस्कनुहोस्', 'Sign out')))],
    ));
    if (yes != true) return;
    try { await (delete ? app.deleteMe() : app.signOut()); } catch (e) { if (context.mounted) tell(context, app.problem(e)); }
  }
}

/// Saving on a sub page: busy button, the problem in words, back when it worked.
mixin _Saving<T extends StatefulWidget> on State<T> {
  bool busy = false;
  String? problem;
  Future<void> save(Future<void> Function() work) async {
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() { busy = true; problem = null; });
    try { await work(); if (mounted) Navigator.pop(context); } catch (e) { problem = app.problem(e); }
    if (mounted) setState(() => busy = false);
  }
  List<Widget> end(VoidCallback onPressed, [String? words]) => [ProblemText(problem), const SizedBox(height: 18), BigButton(words ?? app.t('राख्नुहोस्', 'Save'), icon: Icons.check_rounded, busy: busy, onPressed: onPressed)];
}

class _NamePage extends StatefulWidget {
  const _NamePage();
  @override
  State<_NamePage> createState() => _NamePageState();
}

class _NamePageState extends State<_NamePage> with _Saving {
  final name = TextEditingController(text: app.me['name'] as String?), email = TextEditingController(text: app.me['email'] as String?);
  @override
  Widget build(BuildContext context) => SubPage(title: const ('नाम र इमेल', 'Name and email'), children: (context) => [Glass(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    TextField(controller: name, textCapitalization: TextCapitalization.words, decoration: fieldLook(context, app.t('तपाईंको नाम', 'Your name'), icon: Icons.person_outline_rounded)), const SizedBox(height: 14),
    TextField(controller: email, keyboardType: TextInputType.emailAddress, autocorrect: false, decoration: fieldLook(context, app.t('इमेल (नभए पनि हुन्छ)', 'Email (not needed)'), icon: Icons.mail_outline_rounded)),
    ...end(() => save(() => app.saveProfile({'name': name.text.trim(), 'email': email.text.trim().isEmpty ? null : email.text.trim()}))),
  ]))]);
}

class _PasswordPage extends StatefulWidget {
  const _PasswordPage();
  @override
  State<_PasswordPage> createState() => _PasswordPageState();
}

class _PasswordPageState extends State<_PasswordPage> with _Saving {
  final old = TextEditingController(), next = TextEditingController();
  final has = app.me['has_password'] != false;
  @override
  Widget build(BuildContext context) => SubPage(title: const ('पासवर्ड', 'Password'), children: (context) => [Glass(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    if (has) ...[PasswordField(old, label: app.t('अहिलेको पासवर्ड', 'Current password')), const SizedBox(height: 14)],
    PasswordField(next, label: app.t('नयाँ पासवर्ड', 'New password'), hint: app.t('कम्तीमा 6 अक्षर वा अंक', 'At least 6 letters or numbers'), fresh: true),
    ...end(() => next.text.length < 6 ? setState(() => problem = app.t('पासवर्ड कम्तीमा 6 अक्षरको राख्नुहोस्।', 'The password needs at least 6 letters or numbers.')) : save(() => app.savePassword(old.text, next.text))),
  ]))]);
}

class _PlacePage extends StatefulWidget {
  const _PlacePage();
  @override
  State<_PlacePage> createState() => _PlacePageState();
}

class _PlacePageState extends State<_PlacePage> with _Saving {
  final place = PlaceChoice();
  @override
  Widget build(BuildContext context) => SubPage(title: const ('मेरो घरको ठाउँ', 'Where I live'), children: (context) => [Glass(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
    PlacePicker(place),
    if (app.me['verification_status'] == 'verified') Padding(padding: const EdgeInsets.only(top: 12), child: Text(app.t('अर्को वडामा सरे परिचय फेरि प्रमाणित गर्नुपर्छ।', 'In another ward your identity must be checked again.'), style: TextStyle(color: Look.of(context).soft))),
    ...end(() { final at = place.value; if (at == null) { setState(() => problem = app.t('वडा नम्बरसम्म छान्नुहोस्।', 'Choose down to the ward number.')); } else { save(() => app.savePlace(at)); } }),
  ]))]);
}

class HouseholdPage extends StatefulWidget {
  const HouseholdPage({super.key});
  @override
  State<HouseholdPage> createState() => _HouseholdPageState();
}

class _HouseholdPageState extends State<HouseholdPage> with _Saving {
  int members = app.me['members'] as int? ?? 1;
  final special = {...((app.me['special'] as List?) ?? []).cast<String>()};
  List<Json> people = [...((app.me['household'] as List?) ?? []).cast<Json>()];

  Future<void> _edit([Json? before]) async {
    final p = await showModalBottomSheet<Json>(context: context, isScrollControlled: true, useSafeArea: true, backgroundColor: Colors.transparent, builder: (_) => _PersonSheet(before));
    if (p == null) return;
    setState(() {
      people = [for (final x in people) if (!identical(x, before)) x, if (p.isNotEmpty) p];
      if (members < people.length + 1) members = people.length + 1;
      special.addAll((p['special'] as List? ?? const []).cast<String>());
    });
  }

  @override
  Widget build(BuildContext context) => SubPage(title: const ('घरमा को को छन्?', 'Who lives at home?'), children: (context) {
    final look = Look.of(context);
    return [Glass(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Counter(text: app.t('तपाईं सहित जम्मा कति जना?', 'How many, with you?'), value: members, least: people.length + 1, most: 50, onChanged: (v) => setState(() => members = v)),
      const SizedBox(height: 18), Text(app.t('घरमा यी कोही छन्?', 'Is anyone at home…'), style: const TextStyle(fontWeight: FontWeight.w700)),
      Text(app.t('छन् भने मद्दत पहिला पुर्‍याउन सजिलो हुन्छ।', 'It helps the ward reach them first.'), style: TextStyle(color: look.soft)), const SizedBox(height: 8),
      Wrap(spacing: 8, runSpacing: 8, children: [for (final MapEntry(:key, value: (ne, en)) in specials.entries) Choice(app.t(ne, en), on: special.contains(key), onTap: () => setState(() => special.contains(key) ? special.remove(key) : special.add(key)))]),
      const SizedBox(height: 18), Text(app.t('घरका मानिस (नलेखे पनि हुन्छ)', 'People at home (not needed)'), style: const TextStyle(fontWeight: FontWeight.w700)),
      for (final p in people) ListTile(contentPadding: EdgeInsets.zero, minTileHeight: 56, leading: CircleAvatar(backgroundColor: Look.fill('info'), foregroundColor: Colors.white, child: Text('${p['name']}'.characters.first)), title: Text('${p['name']}', style: const TextStyle(fontWeight: FontWeight.w600)),
        subtitle: Text([if (p['age'] != null) app.t('${p['age']} वर्ष', '${p['age']} years'), for (final s in (p['special'] as List)) app.t(specials[s]!.$1, specials[s]!.$2)].join(', ')), trailing: const Icon(Icons.edit_outlined), onTap: () => _edit(p)),
      const SizedBox(height: 8),
      OutlinedButton.icon(style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(52), foregroundColor: look.accent), onPressed: people.length >= 30 ? null : _edit, icon: const Icon(Icons.person_add_alt_1_rounded), label: Text(app.t('मानिस थप्नुहोस्', 'Add a person'))),
      ...end(() => save(() => app.saveProfile({'members': members, 'special': special.toList(), 'household': people}))),
    ]))];
  });
}

/// Gives back the person, or an empty map when it was removed.
class _PersonSheet extends StatefulWidget {
  const _PersonSheet(this.before);
  final Json? before;
  @override
  State<_PersonSheet> createState() => _PersonSheetState();
}

class _PersonSheetState extends State<_PersonSheet> {
  late final name = TextEditingController(text: widget.before?['name'] as String?), age = TextEditingController(text: '${widget.before?['age'] ?? ''}');
  late final special = {...((widget.before?['special'] as List?) ?? []).cast<String>()};
  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
    child: Material(color: Look.of(context).sheet, borderRadius: const BorderRadius.vertical(top: Radius.circular(30)), child: SingleChildScrollView(padding: EdgeInsets.fromLTRB(20, 24, 20, 20 + MediaQuery.paddingOf(context).bottom), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
      TextField(controller: name, autofocus: widget.before == null, textCapitalization: TextCapitalization.words, maxLength: 80, decoration: fieldLook(context, app.t('नाम वा नाता (जस्तै आमा)', 'Name or relation (like Mother)')).copyWith(counterText: '')), const SizedBox(height: 12),
      TextField(controller: age, keyboardType: TextInputType.number, maxLength: 3, decoration: fieldLook(context, app.t('उमेर', 'Age')).copyWith(counterText: '')), const SizedBox(height: 14),
      Wrap(spacing: 8, runSpacing: 8, children: [for (final MapEntry(:key, value: (ne, en)) in specials.entries) Choice(app.t(ne, en), on: special.contains(key), onTap: () => setState(() => special.contains(key) ? special.remove(key) : special.add(key)))]), const SizedBox(height: 18),
      BigButton(app.t('ठीक छ', 'Done'), icon: Icons.check_rounded, onPressed: () { if (name.text.trim().isEmpty) return; final a = int.tryParse(age.text); Navigator.pop(context, <String, dynamic>{'name': name.text.trim(), 'age': a != null && a <= 120 ? a : null, 'special': special.toList()}); }),
      if (widget.before != null) TextButton(style: TextButton.styleFrom(minimumSize: const Size.fromHeight(50), foregroundColor: Look.of(context).risk('danger')), onPressed: () => Navigator.pop(context, <String, dynamic>{}), child: Text(app.t('हटाउनुहोस्', 'Remove'))),
    ]))),
  );
}

/// The identity: which paper, its number, a photo of each side. The ward looks at it and decides.
class KycPage extends StatefulWidget {
  const KycPage({super.key});
  @override
  State<KycPage> createState() => _KycPageState();
}

class _KycPageState extends State<KycPage> with _Saving {
  String type = 'citizenship';
  final number = TextEditingController();
  Uint8List? front, back;
  bool agreed = false;

  Future<void> _take(void Function(Uint8List) done) async { final x = await askPhoto(context); if (x != null && mounted) setState(() => done(x)); }

  Widget _side(String title, Uint8List? image, void Function(Uint8List) done) {
    final look = Look.of(context);
    return Semantics(button: true, label: title, excludeSemantics: image == null, onTap: image == null && !busy ? () => _take(done) : null, child: Material(
      color: look.field, clipBehavior: Clip.antiAlias, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20), side: BorderSide(color: image == null ? look.line : look.risk('normal'), width: image == null ? 1 : 2)),
      child: InkWell(onTap: busy ? null : () => _take(done), child: SizedBox(height: 150, child: image == null
        ? Column(mainAxisAlignment: MainAxisAlignment.center, children: [Icon(Icons.add_a_photo_outlined, size: 40, color: look.accent), const SizedBox(height: 8), Text(title, textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w600))])
        : Stack(fit: StackFit.expand, children: [Image.memory(image, fit: BoxFit.cover), Align(alignment: Alignment.bottomCenter, child: Container(width: double.infinity, color: const Color(0x99000000), padding: const EdgeInsets.all(6), child: Text(app.t('$title ✓ फेर्न थिच्नुहोस्', '$title ✓ Press to change'), textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, color: Colors.white))))]))),
    ));
  }

  void _send() {
    final wrong = number.text.trim().length < 3 ? app.t('परिचयपत्रको नम्बर लेख्नुहोस्।', 'Write the number on the card.') : front == null ? app.t('अगाडिको फोटो चाहिन्छ।', 'A photo of the front is needed.') : !agreed ? app.t('वडालाई हेर्न दिने ठाउँमा चिन्ह लगाउनुहोस्।', 'Tick that the ward may look at it.') : null;
    if (wrong != null) return setState(() => problem = wrong);
    save(() => app.sendKyc(type: type, number: number.text.trim(), front: front!, back: back));
  }

  @override
  Widget build(BuildContext context) => SubPage(title: const ('परिचय प्रमाणित गर्नुहोस्', 'Verify your identity'), children: (context) {
    final (title, more, icon, tone) = kycWords();
    final status = app.me['verification_status'];
    return [
      if (status == 'pending' || status == 'rejected') Padding(padding: const EdgeInsets.only(bottom: 14), child: Glass(color: Look.fill(tone).withValues(alpha: 0.94), child: Row(children: [Icon(icon, color: Colors.white, size: 30), const SizedBox(width: 14), Expanded(child: Text('$title\n$more', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600)))]))),
      Glass(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(app.t('कुन परिचयपत्र छ?', 'Which card do you have?'), style: const TextStyle(fontWeight: FontWeight.w700)), const SizedBox(height: 8),
        Switcher(value: type, options: [('citizenship', null, app.t('नागरिकता', 'Citizenship')), ('nid', null, app.t('राष्ट्रिय परिचयपत्र', 'National ID'))], onChanged: (v) => setState(() => type = v)), const SizedBox(height: 16),
        TextField(controller: number, maxLength: 50, autocorrect: false, decoration: fieldLook(context, app.t('परिचयपत्रको नम्बर', 'Number on the card'), icon: Icons.badge_outlined).copyWith(counterText: '')), const SizedBox(height: 16),
        Row(children: [Expanded(child: _side(app.t('अगाडि', 'Front'), front, (x) => front = x)), const SizedBox(width: 12), Expanded(child: _side(app.t('पछाडि', 'Back'), back, (x) => back = x))]), const SizedBox(height: 8),
        CheckboxListTile(contentPadding: EdgeInsets.zero, controlAffinity: ListTileControlAffinity.leading, value: agreed, onChanged: (v) => setState(() => agreed = v!), title: Text(app.t('मेरो वडाले यो हेरेर मलाई प्रमाणित गरोस्।', 'My ward may look at this to verify me.'))),
        ...end(_send, app.t('वडालाई पठाउनुहोस्', 'Send to the ward')),
      ])),
    ];
  });
}
