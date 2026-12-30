import 'package:material_ui/material_ui.dart';

import 'glass.dart';
import 'native.dart';
import 'place.dart';
import 'state.dart';

/// Language and light or night, small, at the top of the first pages.
class LookBar extends StatelessWidget {
  const LookBar({super.key});
  @override
  Widget build(BuildContext context) => Live((context) {
    final dark = Look.of(context).dark;
    return Row(children: [
      SizedBox(width: 210, child: Switcher(value: app.language, options: const [('ne', null, 'नेपाली'), ('en', null, 'English')], onChanged: app.setLanguage)),
      const Spacer(),
      IconButton.filledTonal(iconSize: 26, onPressed: () => app.setTheme(dark ? 'light' : 'dark'), icon: Icon(dark ? Icons.light_mode_rounded : Icons.dark_mode_rounded), tooltip: dark ? app.t('उज्यालो', 'Light') : app.t('रात', 'Night')),
    ]);
  });
}

/// Three pages about the app. Swiping past the last one arrives at the login.
class WelcomeScreen extends StatefulWidget {
  const WelcomeScreen({super.key});
  @override
  State<WelcomeScreen> createState() => _WelcomeScreenState();
}

class _WelcomeScreenState extends State<WelcomeScreen> {
  final pages = PageController();
  int at = 0;
  @override
  void dispose() { pages.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) => Live((context) {
    final look = Look.of(context), text = Theme.of(context).textTheme;
    final about = [
      (Icons.notifications_active_rounded, 'warning', app.t('बाढी आउनुअघि खबर', 'A warning before the flood'), app.t('नदी बढ्दा वडाले खबर पठाउँछ। खतरा हुँदा फोन साइलेन्टमा भए पनि ठूलो आवाज आउँछ।', 'Your ward sends a warning when the river rises. In danger the phone is loud, even on silent.')),
      (Icons.volunteer_activism_rounded, 'danger', app.t('एक थिचाइमा मद्दत', 'Help with one press'), app.t('उद्धार, औषधि, खाना वा पानी चाहियो? थिच्नुहोस्। तपाईं भएको ठाउँ वडाले देख्छ।', 'Rescue, medicine, food or water? Press once. The ward sees where you are.')),
      (Icons.family_restroom_rounded, 'normal', app.t('आफ्नो घर, आफ्नो वडा', 'Your home, your ward'), app.t('घरमा को को हुनुहुन्छ भनेपछि बच्चा र ज्येष्ठ नागरिकलाई पहिला मद्दत पुग्छ।', 'Say who lives at home, and help reaches children and the elderly first.')),
    ];
    return Column(children: [
      const Padding(padding: EdgeInsets.fromLTRB(16, 10, 16, 0), child: LookBar()),
      Expanded(child: PageView.builder(
        controller: pages, itemCount: about.length + 1, onPageChanged: (i) { if (i == about.length) { app.introDone(); } else { setState(() => at = i); } },
        itemBuilder: (context, i) {
          if (i == about.length) return const SizedBox();
          final (icon, tone, title, more) = about[i];
          return Center(child: SingleChildScrollView(padding: const EdgeInsets.symmetric(horizontal: 20), child: Glass(padding: const EdgeInsets.fromLTRB(24, 32, 24, 30), radius: 34, child: Column(children: [
            Container(width: 116, height: 116, decoration: BoxDecoration(shape: BoxShape.circle, color: Look.fill(tone)), child: Icon(icon, size: 62, color: Colors.white)),
            const SizedBox(height: 26),
            Text(title, textAlign: TextAlign.center, style: text.headlineMedium?.copyWith(fontWeight: FontWeight.w800, height: 1.3)), const SizedBox(height: 12),
            Text(more, textAlign: TextAlign.center, style: text.bodyLarge?.copyWith(fontSize: 18, height: 1.5)),
          ]))));
        },
      )),
      Padding(padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.paddingOf(context).bottom), child: Column(children: [
        Row(mainAxisAlignment: MainAxisAlignment.center, children: [for (var i = 0; i < about.length; i++) AnimatedContainer(duration: const Duration(milliseconds: 200), margin: const EdgeInsets.all(4), height: 9, width: i == at ? 28 : 9, decoration: BoxDecoration(color: i == at ? look.accent : look.soft.withValues(alpha: 0.5), borderRadius: BorderRadius.circular(5)))]),
        const SizedBox(height: 14),
        BigButton(at == about.length - 1 ? app.t('सुरु गर्नुहोस्', 'Start') : app.t('अर्को', 'Next'), icon: Icons.arrow_forward_rounded,
          onPressed: () => at == about.length - 1 ? app.introDone() : pages.nextPage(duration: const Duration(milliseconds: 300), curve: Curves.easeOut)),
      ])),
    ]);
  });
}

enum _Page { login, person, place, forgot }

/// Login with phone or email and a password, or a new account in two steps. The identity (KYC) comes later, in the app.
class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key});
  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  _Page page = _Page.login;
  final login = TextEditingController(), password = TextEditingController(), name = TextEditingController(), phone = TextEditingController(), email = TextEditingController(), code = TextEditingController();
  final place = PlaceChoice();
  bool busy = false, needCode = false;
  String? problem;

  void _go(_Page p) => setState(() { page = p; problem = null; });

  Future<void> _run(Future<void> Function() work) async {
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() { busy = true; problem = null; });
    try { await work(); } catch (e) {
      final why = e is Problem ? e.code : '';
      if (why == 'PHONE_ALREADY_REGISTERED') needCode = true;
      problem = app.problem(e);
      if (why == 'HAS_ACCOUNT') { login.text = phone.text; page = _Page.login; }
      if (why == 'EMAIL_TAKEN') page = _Page.person;
    }
    if (mounted) setState(() => busy = false);
  }

  void _next() {
    final wrong = name.text.trim().length < 2 ? app.t('आफ्नो नाम लेख्नुहोस्।', 'Write your name.')
        : !RegExp(r'^(\+?977)?9[678]\d{8}$').hasMatch(phone.text.replaceAll(RegExp(r'[\s-]'), '')) ? app.t('मोबाइल नम्बर मिलेन। 98 वा 97 बाट सुरु हुने 10 अंक लेख्नुहोस्।', 'The mobile number is not right. It has 10 digits and starts with 98 or 97.')
        : email.text.trim().isNotEmpty && !email.text.contains('@') ? app.t('इमेल मिलेन।', 'The email is not right.')
        : password.text.length < 6 ? app.t('पासवर्ड कम्तीमा 6 अक्षरको राख्नुहोस्।', 'The password needs at least 6 letters or numbers.') : null;
    if (wrong != null) return setState(() => problem = wrong);
    _go(_Page.place);
  }

  Future<void> _create() async {
    final at = place.value;
    if (at == null) return setState(() => problem = app.t('वडा नम्बरसम्म छान्नुहोस्।', 'Choose down to the ward number.'));
    await _run(() async {
      if (app.config?['verify_phone'] == true && !needCode) { await app.askCode(phone.text); setState(() => needCode = true); return; }
      await app.signUp({'name': name.text.trim(), 'phone': phone.text, 'email': email.text.trim(), 'password': password.text, 'code': code.text.trim(), ...at});
    });
  }

  Widget _phoneField() => TextField(controller: phone, keyboardType: TextInputType.phone, autofillHints: const [AutofillHints.telephoneNumber], decoration: fieldLook(context, app.t('मोबाइल नम्बर', 'Mobile number'), icon: Icons.phone_android_rounded));
  Widget _codeField(String hint) => TextField(controller: code, keyboardType: TextInputType.number, maxLength: 6, autofillHints: const [AutofillHints.oneTimeCode], decoration: fieldLook(context, app.t('6 अंकको कोड', '6-digit code'), hint: hint, icon: Icons.pin_outlined).copyWith(counterText: ''));
  bool get _sms => app.config?['verify_phone'] == true;

  @override
  Widget build(BuildContext context) => Live((context) {
    final look = Look.of(context), text = Theme.of(context).textTheme;
    const gap = SizedBox(height: 14);
    Widget link(String t, VoidCallback go) => TextButton(style: TextButton.styleFrom(minimumSize: const Size.fromHeight(48), foregroundColor: look.accent, textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)), onPressed: busy ? null : go, child: Text(t));
    final (title, fields) = switch (page) {
      _Page.login => (app.t('लगइन गर्नुहोस्', 'Sign in'), <Widget>[
        TextField(controller: login, keyboardType: TextInputType.emailAddress, autocorrect: false, autofillHints: const [AutofillHints.username], decoration: fieldLook(context, app.t('मोबाइल नम्बर वा इमेल', 'Mobile number or email'), icon: Icons.person_outline_rounded)), gap,
        PasswordField(password, label: app.t('पासवर्ड', 'Password')),
        ProblemText(problem), const SizedBox(height: 18),
        BigButton(app.t('भित्र जानुहोस्', 'Sign in'), icon: Icons.login_rounded, busy: busy, onPressed: () => login.text.trim().isEmpty || password.text.isEmpty ? setState(() => problem = app.t('नम्बर र पासवर्ड दुवै लेख्नुहोस्।', 'Write both the number and the password.')) : _run(() => app.signIn(login.text.trim(), password.text))),
        link(app.t('पासवर्ड बिर्सनुभयो?', 'Forgot the password?'), () { _go(_Page.forgot); app.loadConfig().catchError((Object _) {}); }),
        Divider(color: look.line), const SizedBox(height: 8),
        BigButton(app.t('नयाँ खाता खोल्नुहोस्', 'Create a new account'), icon: Icons.person_add_alt_1_rounded, color: Look.fill('normal'), onPressed: busy ? null : () => _go(_Page.person)),
      ]),
      _Page.person => (app.t('नयाँ खाता (1/2)', 'New account (1/2)'), <Widget>[
        TextField(controller: name, textCapitalization: TextCapitalization.words, autofillHints: const [AutofillHints.name], decoration: fieldLook(context, app.t('तपाईंको नाम', 'Your name'), icon: Icons.person_outline_rounded)), gap,
        _phoneField(), gap,
        TextField(controller: email, keyboardType: TextInputType.emailAddress, autocorrect: false, autofillHints: const [AutofillHints.email], decoration: fieldLook(context, app.t('इमेल (नभए पनि हुन्छ)', 'Email (not needed)'), icon: Icons.mail_outline_rounded)), gap,
        PasswordField(password, label: app.t('नयाँ पासवर्ड', 'New password'), hint: app.t('कम्तीमा 6 अक्षर वा अंक', 'At least 6 letters or numbers'), fresh: true),
        ProblemText(problem), const SizedBox(height: 18),
        BigButton(app.t('अर्को', 'Next'), icon: Icons.arrow_forward_rounded, onPressed: _next),
        link(app.t('मेरो खाता छ', 'I have an account'), () => _go(_Page.login)),
      ]),
      _Page.place => (app.t('घर कहाँ हो? (2/2)', 'Where is your home? (2/2)'), <Widget>[
        PlacePicker(place),
        if (needCode) ...[gap, _codeField(_sms ? app.t('SMS मा आएको कोड', 'From the SMS') : app.t('यो नम्बर वडामा दर्ता छ। वडा कार्यालयमा फोन गरेर कोड लिनुहोस्।', 'The ward already knows this number. Call the ward office for the code.'))],
        ProblemText(problem), const SizedBox(height: 18),
        BigButton(_sms && !needCode ? app.t('SMS मा कोड माग्नुहोस्', 'Send me a code by SMS') : app.t('खाता खोल्नुहोस्', 'Create the account'), icon: Icons.check_rounded, color: Look.fill('normal'), busy: busy, onPressed: _create),
        link(app.t('पछाडि', 'Back'), () => _go(_Page.person)),
        Text(app.t('यो जानकारी तपाईंको वडा र नगरपालिकाले मात्र देख्छ।', 'Only your ward and municipality see this.'), textAlign: TextAlign.center, style: TextStyle(fontSize: 14, color: look.soft)),
      ]),
      _Page.forgot => (app.t('नयाँ पासवर्ड', 'A new password'), <Widget>[
        Text(_sms ? app.t('SMS मा आउने कोडले नयाँ पासवर्ड राख्न सकिन्छ।', 'A code by SMS lets you set a new password.') : app.t('वडा कार्यालयमा फोन गर्नुहोस्। उहाँहरूले 6 अंकको कोड दिनुहुन्छ।', 'Call your ward office. They give you a 6-digit code.')), gap,
        _phoneField(), if (_sms) link(app.t('कोड माग्नुहोस्', 'Send me the code'), () => _run(() => app.askCode(phone.text))) else gap,
        _codeField(''), gap,
        PasswordField(password, label: app.t('नयाँ पासवर्ड', 'New password'), hint: app.t('कम्तीमा 6 अक्षर वा अंक', 'At least 6 letters or numbers'), fresh: true),
        ProblemText(problem), const SizedBox(height: 18),
        BigButton(app.t('राख्नुहोस्', 'Save'), icon: Icons.check_rounded, busy: busy, onPressed: () => code.text.trim().length != 6 || password.text.length < 6 ? setState(() => problem = app.t('कोड र पासवर्ड फेरि हेर्नुहोस्।', 'Check the code and the password.')) : _run(() => app.resetPassword(phone.text, code.text.trim(), password.text))),
        link(app.t('पछाडि', 'Back'), () => _go(_Page.login)),
      ]),
    };
    return PopScope(
      canPop: page == _Page.login,
      onPopInvokedWithResult: (done, _) { if (!done && !busy) _go(page == _Page.place ? _Page.person : _Page.login); },
      child: ListView(padding: EdgeInsets.fromLTRB(16, 10, 16, 32 + MediaQuery.paddingOf(context).bottom), keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag, children: [
        const LookBar(), const SizedBox(height: 26),
        Text('सुनियो', style: text.displaySmall?.copyWith(fontWeight: FontWeight.w800)),
        Text(app.t('बाढी आउनुअघि खबर, र चाहिँदा मद्दत।', 'A warning before the flood, and help when you need it.'), style: text.titleMedium), const SizedBox(height: 18),
        AutofillGroup(key: ValueKey(page), child: Glass(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(title, style: text.titleLarge?.copyWith(fontWeight: FontWeight.w800)), const SizedBox(height: 16), ...fields,
        ]))),
        const SizedBox(height: 14),
        // Danger does not wait for an account.
        Glass(padding: const EdgeInsets.all(8), child: Row(children: [
          for (final (number, icon, ne, en) in const [('100', Icons.local_police_outlined, 'प्रहरी', 'Police'), ('102', Icons.medical_services_outlined, 'एम्बुलेन्स', 'Ambulance'), ('101', Icons.fire_truck_outlined, 'दमकल', 'Fire')])
            Expanded(child: InkWell(borderRadius: BorderRadius.circular(18), onTap: () => Native.dial(number), child: Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Column(children: [Icon(icon, color: look.risk('danger')), Text(app.t(ne, en), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)), Text(number, style: const TextStyle(fontWeight: FontWeight.w800))])))),
        ])),
      ]),
    );
  });
}
