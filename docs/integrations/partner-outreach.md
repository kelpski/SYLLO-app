# School platform integrations: feasibility and outreach

_Researched 23 Dec 2026. Re-check before contacting anyone: contacts and policies change._

| Platform | Public developer API? | Can Werloo connect today? | Who decides |
| --- | --- | --- | --- |
| Google Classroom | Yes (Google Classroom API) | Yes, technically. Needs Google's OAuth app verification, and each school's Google Workspace admin must allow Werloo for students under 18 | Google (verification) + each school's IT admin |
| E-klase | None published that we could find | No. Needs an agreement with the E-klase operator | E-klase operator (and schools, which control the student data) |
| Mykoob | None published that we could find | No. Needs an agreement with the Mykoob operator | Mykoob operator (and schools) |

Werloo's code is ready for all three: `packages/integrations` has the `SchoolProvider`
interface, a flag-gated E-klase provider and planned providers for Mykoob and Google Classroom.
Until an agreement exists, students use screenshot, text and PDF import.

## Google Classroom: steps
1. Create a Google Cloud project for Werloo and enable the Google Classroom API.
2. Configure the OAuth consent screen (name, logo, privacy policy URL, terms URL, support email,
   verified domain). Request only read scopes, e.g. `classroom.courses.readonly`,
   `classroom.coursework.me.readonly`, `classroom.announcements.readonly`.
3. Submit the app for Google's OAuth verification (required for these scopes before public use).
4. For each school using Google Workspace for Education: the school's Workspace admin must
   configure Werloo as an allowed third-party app. Students designated as under 18 cannot use
   unconfigured third-party apps
   (see https://support.google.com/edu/classroom/answer/15163043).
5. Build `GoogleClassroomProvider` on the existing Google OAuth code in `packages/integrations`.

## E-klase: contact
Only published business contact found: E-klase marketing project manager, ZMistre@e-klase.lv
(https://www.e-klase.lv/kontakti). Ask her to forward the request to whoever handles
partnerships or technical integrations.

## Mykoob: contact
Help centre: https://help.mykoob.lv/ (no partnership contact found on the public site).

## Message template (Latvian) — E-klase / Mykoob

> **Temats:** Sadarbības piedāvājums: skolēnu plānošanas lietotnes Werloo integrācija ar [E-klasi / Mykoob]
>
> Labdien!
>
> Esmu [vārds, uzvārds], [amats] uzņēmumā [uzņēmuma nosaukums]. Mēs izstrādājam Werloo — lietotni
> 13–19 gadus veciem skolēniem, kas palīdz plānot mājasdarbus, pārbaudes darbus un mācību laiku.
>
> Vēlamies piedāvāt skolēniem iespēju pēc pašu izvēles savienot savu [E-klases / Mykoob] kontu ar
> Werloo, lai mājasdarbi, pārbaudes darbu datumi un stundu saraksts parādītos automātiski.
> Mums būtu nepieciešama tikai **lasīšanas** piekļuve šiem datiem.
>
> Svarīgi:
> - mēs **neprasām un neglabājam** lietotāju paroles; vēlamies izmantot jūsu apstiprinātu
>   autorizācijas veidu (piemēram, OAuth);
> - neizmantojam neoficiālus piekļuves veidus un datu "skrāpēšanu";
> - skolēns jebkurā brīdī var atsaukt piekļuvi, un dati tiek dzēsti;
> - esam gatavi noslēgt datu apstrādes līgumu un ievērot jūsu un skolu prasības.
>
> Vai jums ir oficiāla API vai partneru programma trešo pušu lietotnēm? Ja jā, lūdzu, norādiet,
> ar ko mums sazināties par tehniskajām un juridiskajām prasībām. Ja tādas vēl nav — vai būtu
> iespējams sarunāties par tās izveidi vai pilotprojektu ar dažām skolām?
>
> Labprāt parādīsim lietotni un atbildēsim uz jautājumiem par datu drošību.
>
> Ar cieņu,
> [vārds, uzvārds]
> [tālrunis], [e-pasts]@werloo.com, https://werloo.com

## Message template (Latvian) — school IT admin (Google Classroom)

> **Temats:** Lūgums atļaut lietotni Werloo skolas Google Workspace kontos
>
> Labdien!
>
> Mūsu lietotne Werloo palīdz skolēniem plānot mājasdarbus un mācības. Skolēni varētu pēc pašu
> izvēles savienot savu Google Classroom kontu, lai uzdevumi un termiņi parādītos automātiski.
> Lietotne prasa tikai lasīšanas piekļuvi (kursi, uzdevumi, paziņojumi) un ir izgājusi Google
> verifikāciju.
>
> Tā kā skolēni līdz 18 gadu vecumam var lietot tikai administratora konfigurētas trešo pušu
> lietotnes, lūdzam pievienot Werloo (OAuth klienta ID: [ID]) atļauto lietotņu sarakstam
> Google Admin konsolē. Datu apstrādes informācija: https://werloo.com/lv/privacy.
>
> Ar cieņu,
> [vārds, uzvārds], [e-pasts]@werloo.com, https://werloo.com
