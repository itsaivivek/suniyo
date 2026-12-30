import 'package:material_ui/material_ui.dart';

import 'glass.dart';
import 'join.dart';
import 'native.dart';
import 'state.dart';
import 'update.dart';

class InfoTab extends LiveTab {
  const InfoTab({super.key});
  @override
  Widget show(BuildContext context) {
    final look = Look.of(context);
    final h = app.home!, ward = h['ward'] as Json, me = h['me'] as Json;
    final contacts = [if (ward['phone'] != null) {'name_ne': 'वडा कार्यालय', 'name_en': 'Ward office', 'phone': ward['phone']}, ...(h['contacts'] as List).cast<Json>()];
    Widget row(IconData icon, String title, {String? more, VoidCallback? onTap, Color? color}) => ListTile(contentPadding: const EdgeInsets.symmetric(horizontal: 8), leading: Icon(icon, color: color ?? look.accent), title: Text(title, style: TextStyle(fontWeight: FontWeight.w600, color: color)), subtitle: more == null ? null : Text(more), onTap: onTap, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)));
    const pad = EdgeInsets.all(8);
    return ListView(padding: const EdgeInsets.fromLTRB(16, 10, 16, 130), children: [
      Text(app.t('जानकारी', 'Info'), style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
      Heading(app.t('वडा प्रमाणीकरण', 'Ward verification')),
      Glass(padding: pad, child: Column(children: [
        _verificationRow(context, me),
      ])),
      Heading(app.t('आपतकालीन फोन', 'Emergency numbers')),
      Glass(padding: pad, child: Column(children: [for (final c in contacts) row(Icons.call_rounded, app.name(c), more: '${c['phone']}', onTap: () => Native.dial('${c['phone']}'))])),
      Heading(app.t('आश्रयस्थल', 'Shelters')),
      Glass(padding: pad, child: Column(children: [
        for (final s in (h['shelters'] as List).cast<Json>()) row(Icons.night_shelter_outlined, app.name(s), more: s['capacity'] == null ? null : app.t('${s['capacity']} जना अट्छ', 'Room for ${s['capacity']}'), onTap: s['lat'] == null ? null : () => Native.map((s['lat'] as num).toDouble(), (s['lng'] as num).toDouble(), app.name(s))),
        if ((h['shelters'] as List).isEmpty) Padding(padding: pad, child: Text(app.t('वडाले अझै राखेको छैन।', 'The ward has not added any yet.'))),
      ])),
      Heading(app.t('यो एप', 'This app')),
      Glass(padding: pad, child: Column(children: [
        if (app.update case final u?) row(Icons.system_update_rounded, app.t('नयाँ संस्करण ${u['version']}', 'New version ${u['version']}'), more: app.t('अपडेट गर्न थिच्नुहोस्', 'Press to update'), onTap: () => downloadUpdate(context)),
        row(Icons.campaign_outlined, app.t('साइरन कस्तो सुनिन्छ?', 'How does the siren sound?'), more: app.t('5 सेकेन्ड बज्छ', 'Plays for 5 seconds'), onTap: Native.test),
        row(Icons.person_outline_rounded, app.t('मेरो विवरण', 'My details'), more: '${me['name']}, ${me['phone']}', onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const _EditProfile()))),
        row(Icons.translate_rounded, app.language == 'ne' ? 'English' : 'नेपाली', onTap: () => app.setLanguage(app.language == 'ne' ? 'en' : 'ne')),
        row(Icons.dns_outlined, app.t('वडाको सर्भर', 'Ward server'), more: '${Uri.parse(app.server!).host}, ${app.online ? app.t('जोडिएको', 'connected') : app.t('जोडिएको छैन', 'not connected')}. v${app.version}'),
        row(Icons.delete_outline_rounded, app.t('मेरो विवरण मेटाउनुहोस्', 'Delete my details'), color: look.risk('danger'), onTap: () => _delete(context)),
      ])),
    ]);
  }

  Widget _verificationRow(BuildContext context, Json me) {
    final look = Look.of(context);
    final status = (me['verification_status'] as String?) ?? 'unverified';
    final note = me['verification_note'] as String?;
    final (title, more, icon, color) = switch (status) {
      'verified' => (app.t('प्रमाणित बासिन्दा', 'Verified resident'), app.t('तपाईंको वडाले तपाईंलाई प्रमाणित गरिसकेको छ।', 'Your ward has verified your residence.'), Icons.verified_user_rounded, look.risk('normal')),
      'pending' => (app.t('वडा जाँच बाँकी', 'Pending ward verification'), app.t('तपाईंको कागजात वडाले जाँच गर्दैछ।', 'Your ward office is reviewing your document.'), Icons.hourglass_top_rounded, look.risk('warning')),
      'rejected' => (app.t('पुनः अपलोड गर्नुहोस्', 'Rejected — re-upload ID'), note?.isNotEmpty == true ? note! : app.t('नागरिकता वा NID फेरि अपलोड गर्नुहोस्।', 'Upload a clear Citizenship or NID photo again.'), Icons.error_outline_rounded, look.risk('danger')),
      _ => (app.t('परिचय प्रमाणित गर्नुहोस्', 'Verify with Citizenship / NID'), app.t('नागरिकता वा NID अपलोड गरी वडामा प्रमाणित हुनुहोस्।', 'Upload your Citizenship or NID so your ward can verify you.'), Icons.badge_outlined, look.accent),
    };
    return ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 8),
      leading: Icon(icon, color: color),
      title: Text(title, style: TextStyle(fontWeight: FontWeight.w600, color: status == 'unverified' ? null : color)),
      subtitle: Text(more),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      onTap: status == 'verified' ? null : () async {
        try {
          final url = await app.verifyLink();
          await Native.openUrl(url);
        } catch (e) {
          if (context.mounted) tell(context, app.problem(e));
        }
      },
    );
  }

  Future<void> _delete(BuildContext context) async {
    final yes = await showDialog<bool>(context: context, builder: (c) => AlertDialog(
      title: Text(app.t('सबै मेटाउने?', 'Delete everything?')), content: Text(app.t('वडाबाट तपाईंको नाम, नम्बर र मागहरू मेटिन्छन्। यो फोनमा सूचना आउन बन्द हुन्छ।', 'Your name, number and requests are removed from the ward. Alerts stop coming to this phone.')),
      actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: Text(app.t('नमेटाउनुहोस्', 'Keep'))), FilledButton(style: FilledButton.styleFrom(backgroundColor: Look.fill('danger'), foregroundColor: Colors.white), onPressed: () => Navigator.pop(c, true), child: Text(app.t('मेटाउनुहोस्', 'Delete')))],
    ));
    if (yes != true) return;
    try { await app.deleteMe(); } catch (e) { if (context.mounted) tell(context, app.problem(e)); }
  }
}

class _EditProfile extends StatelessWidget {
  const _EditProfile();
  @override
  Widget build(BuildContext context) => Scaffold(body: RiverBackground(level: 0.2, child: SafeArea(child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 32), children: [
    Row(children: [IconButton(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.arrow_back_rounded), tooltip: app.t('पछाडि', 'Back')), Text(app.t('मेरो विवरण', 'My details'), style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700))]),
    const SizedBox(height: 10), const ProfileForm(joining: false),
  ]))));
}
