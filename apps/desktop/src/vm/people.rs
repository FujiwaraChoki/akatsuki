//! People in a thread: avatar initials and whose face leads a list row. The colour itself comes
//! from `akatsuki_tokens::avatar_index` (the same hash on every client), drawn by `Theme::avatar`.

use akatsuki_core::model::Addr;

/// Up to two uppercase initials: the first letters of the first and last words of the display
/// name, else of the first and last runs of letters and digits in the address's local part
/// (`sam.example@x` → `SE`); `?` when there is nothing to take.
pub fn initials_of(name: Option<&str>, email: &str) -> String {
    // A display name that is just the address carries no more than the address.
    let name = name.map(str::trim).filter(|n| !n.is_empty() && !n.contains('@'));
    let from_words = |words: Vec<&str>| -> String {
        let first = |w: &str| w.chars().find(|c| c.is_alphanumeric());
        let mut out = String::new();
        if let Some(c) = words.first().and_then(|w| first(w)) {
            out.extend(c.to_uppercase());
        }
        if words.len() > 1
            && let Some(c) = words.last().and_then(|w| first(w))
        {
            out.extend(c.to_uppercase());
        }
        out
    };
    if let Some(n) = name {
        let words: Vec<&str> = n.split_whitespace().filter(|w| w.chars().any(char::is_alphanumeric)).collect();
        let s = from_words(words);
        if !s.is_empty() {
            return s;
        }
    }
    let local = email.trim().split('@').next().unwrap_or("");
    let parts: Vec<&str> = local.split(|c: char| !c.is_alphanumeric()).filter(|p| !p.is_empty()).collect();
    let s = from_words(parts);
    if s.is_empty() { "?".into() } else { s }
}

/// Whose avatar leads a list row: the last sender unless that is the user, else the first
/// participant who is not the user, else the user (a thread with only themselves in it).
/// `mine` holds the user's addresses, lowercased.
pub fn row_person<'a>(last_from: Option<&'a Addr>, participants: &'a [Addr], mine: &[String]) -> Option<&'a Addr> {
    let is_mine = |a: &Addr| mine.iter().any(|m| m.eq_ignore_ascii_case(a.email.trim()));
    match last_from {
        Some(a) if !is_mine(a) => Some(a),
        _ => participants.iter().find(|p| !is_mine(p)).or(last_from).or_else(|| participants.first()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initials_come_from_the_name_first() {
        assert_eq!(initials_of(Some("Ada Lovelace"), "ada@example.com"), "AL");
        assert_eq!(initials_of(Some("ada king lovelace"), "x@y.z"), "AL");
        assert_eq!(initials_of(Some("Cher"), "c@y.z"), "C");
        assert_eq!(initials_of(Some("  Émile  Zola "), "e@y.z"), "ÉZ");
        assert_eq!(initials_of(Some("Sam (via Slack)"), "s@y.z"), "SS");
    }

    #[test]
    fn initials_fall_back_to_the_local_part() {
        assert_eq!(initials_of(None, "sam.example@x.org"), "SE");
        assert_eq!(initials_of(None, "first_middle-last@x.org"), "FL");
        assert_eq!(initials_of(None, "noreply@x.org"), "N");
        assert_eq!(initials_of(Some(""), "j2@x.org"), "J");
        assert_eq!(initials_of(Some("ada@example.com"), "ada@example.com"), "A");
        assert_eq!(initials_of(Some("— —"), "...@x.org"), "?");
        assert_eq!(initials_of(None, ""), "?");
    }

    #[test]
    fn the_row_shows_the_other_person() {
        let me = Addr::new(Some("Me"), "me@akatsuki.app");
        let bob = Addr::new(Some("Bob"), "bob@x.org");
        let cat = Addr::new(None, "cat@x.org");
        let mine = vec!["me@akatsuki.app".to_owned()];
        // Someone else wrote last.
        assert_eq!(row_person(Some(&bob), &[bob.clone(), me.clone()], &mine), Some(&bob));
        // I wrote last: the first other participant.
        let ps = [me.clone(), cat.clone(), bob.clone()];
        assert_eq!(row_person(Some(&me), &ps, &mine), Some(&cat));
        // Only me in the thread.
        assert_eq!(row_person(Some(&me), std::slice::from_ref(&me), &mine), Some(&me));
        // No sender at all.
        assert_eq!(row_person(None, &[], &mine), None);
        assert_eq!(row_person(None, std::slice::from_ref(&cat), &mine), Some(&cat));
    }
}
