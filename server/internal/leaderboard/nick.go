package leaderboard

import (
	"crypto/sha256"
	"encoding/binary"
	"strconv"
	"unicode"
	"unicode/utf8"
)

// adjectives in the masculine and feminine forms: the animal's gender picks one.
var adjectives = [][2]string{
	{"ленивый", "ленивая"}, {"быстрый", "быстрая"}, {"розовый", "розовая"}, {"хитрый", "хитрая"},
	{"сонный", "сонная"}, {"весёлый", "весёлая"}, {"храбрый", "храбрая"}, {"пушистый", "пушистая"},
	{"задумчивый", "задумчивая"}, {"гордый", "гордая"}, {"шустрый", "шустрая"}, {"мудрый", "мудрая"},
	{"тихий", "тихая"}, {"громкий", "громкая"}, {"смелый", "смелая"}, {"добрый", "добрая"},
	{"озорной", "озорная"}, {"важный", "важная"}, {"сияющий", "сияющая"}, {"звёздный", "звёздная"},
	{"лунный", "лунная"}, {"солнечный", "солнечная"}, {"мятный", "мятная"}, {"лиловый", "лиловая"},
	{"золотой", "золотая"}, {"серебряный", "серебряная"}, {"янтарный", "янтарная"}, {"бирюзовый", "бирюзовая"},
	{"полосатый", "полосатая"}, {"пятнистый", "пятнистая"}, {"кудрявый", "кудрявая"}, {"усатый", "усатая"},
	{"круглый", "круглая"}, {"румяный", "румяная"}, {"рассеянный", "рассеянная"}, {"загадочный", "загадочная"},
	{"вежливый", "вежливая"}, {"деловой", "деловая"}, {"бодрый", "бодрая"}, {"хрустальный", "хрустальная"},
	{"ворчливый", "ворчливая"}, {"мечтательный", "мечтательная"}, {"отважный", "отважная"}, {"неуклюжий", "неуклюжая"},
	{"ловкий", "ловкая"}, {"прыгучий", "прыгучая"}, {"голодный", "голодная"}, {"сытый", "сытая"},
	{"довольный", "довольная"}, {"удивлённый", "удивлённая"}, {"блестящий", "блестящая"}, {"шоколадный", "шоколадная"},
	{"карамельный", "карамельная"}, {"ванильный", "ванильная"}, {"туманный", "туманная"}, {"снежный", "снежная"},
	{"грозный", "грозная"}, {"нежный", "нежная"}, {"щедрый", "щедрая"}, {"упрямый", "упрямая"},
}

type animal struct {
	name     string
	feminine bool
}

var animals = []animal{
	{"волк", false}, {"заяц", false}, {"лосось", false}, {"варан", false}, {"ёж", false}, {"барсук", false},
	{"енот", false}, {"бобр", false}, {"медведь", false}, {"тюлень", false}, {"пингвин", false}, {"хомяк", false},
	{"кот", false}, {"филин", false}, {"дятел", false}, {"кролик", false}, {"олень", false}, {"жираф", false},
	{"тапир", false}, {"леопард", false}, {"гепард", false}, {"кальмар", false}, {"осьминог", false}, {"краб", false},
	{"дельфин", false}, {"кит", false}, {"слон", false}, {"носорог", false}, {"бегемот", false}, {"ленивец", false},
	{"муравьед", false}, {"тукан", false}, {"хорёк", false}, {"суслик", false}, {"лис", false}, {"тигр", false},
	{"лиса", true}, {"сова", true}, {"панда", true}, {"выдра", true}, {"белка", true}, {"черепаха", true},
	{"рысь", true}, {"коала", true}, {"ласточка", true}, {"лама", true}, {"альпака", true}, {"капибара", true},
	{"мышь", true}, {"утка", true}, {"цапля", true}, {"жаба", true}, {"медуза", true}, {"акула", true},
	{"косатка", true}, {"сорока", true}, {"ящерица", true}, {"улитка", true}, {"пчела", true}, {"зебра", true},
}

// nickAt is the combination number i: "Ленивый волк", "Розовая лиса".
func nickAt(i int) string {
	a := animals[i%len(animals)]
	adjective := adjectives[i/len(animals)%len(adjectives)]
	form := adjective[0]
	if a.feminine {
		form = adjective[1]
	}
	return capitalize(form) + " " + a.name
}

// pickNick starts from the combination the token's hash points at and takes the first one not taken.
// With every combination taken, the same walk goes on with a number after the name.
func pickNick(tokenHash [sha256.Size]byte, taken map[string]bool) string {
	total := len(adjectives) * len(animals)
	start := int(binary.BigEndian.Uint64(tokenHash[:8]) % uint64(total))
	for round := 1; ; round++ {
		for k := range total {
			nick := nickAt((start + k) % total)
			if round > 1 {
				nick += " " + strconv.Itoa(round)
			}
			if !taken[nick] {
				return nick
			}
		}
	}
}

func capitalize(s string) string {
	r, size := utf8.DecodeRuneInString(s)
	return string(unicode.ToUpper(r)) + s[size:]
}
