// Package leaderboard scores the players' attempts and ranks them over the last 30 days (plans/23).
package leaderboard

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"math"
)

// weights.json is rebuilt from telemetry by tools/weights.sh: each track's average gain per attempt.
//
//go:embed weights.json
var weightsJSON []byte

// Group is what a track measures: how much was played, or how well.
type Group string

const (
	Volume  Group = "volume"
	Mastery Group = "mastery"
)

// Difficulty is the game's setting; it scales only the mastery points.
type Difficulty string

var difficultyFactor = map[Difficulty]float64{"easy": 0.5, "normal": 1, "hard": 1.5}

const (
	// pointsPerAttempt: an average attempt makes this many points in each group.
	pointsPerAttempt = 100
	// maxUnitAttempts caps one unit of a rare track at this many average attempts of its group's points.
	maxUnitAttempts = 10
	// maxGain bounds one track's gain in one attempt: far above any real level, it only keeps junk out.
	maxGain = 100_000
)

type weightsFile struct {
	Version  int `json:"version"`
	Attempts int `json:"attempts"`
	Tracks   map[string]struct {
		Group Group   `json:"group"`
		Rate  float64 `json:"rate"`
	} `json:"tracks"`
	Excluded []string `json:"excluded"`
}

// Weights turn an attempt's gains into points. A unit of a track is worth the inverse of its rate, shared
// among its group's tracks: an average attempt makes one attempt's worth in each group, whatever the track.
type Weights struct {
	version  int
	unit     map[string]float64
	mastery  map[string]bool
	excluded map[string]bool
}

// LoadWeights parses a weights file.
func LoadWeights(data []byte) (Weights, error) {
	var file weightsFile
	if err := json.Unmarshal(data, &file); err != nil {
		return Weights{}, fmt.Errorf("parse weights: %w", err)
	}
	if file.Version <= 0 || len(file.Tracks) == 0 {
		return Weights{}, fmt.Errorf("parse weights: version and tracks are required")
	}
	sizes := map[Group]int{}
	for name, t := range file.Tracks {
		if t.Group != Volume && t.Group != Mastery {
			return Weights{}, fmt.Errorf("parse weights: track %s has unknown group %q", name, t.Group)
		}
		sizes[t.Group]++
	}
	w := Weights{version: file.Version, unit: map[string]float64{}, mastery: map[string]bool{}, excluded: map[string]bool{}}
	for name, t := range file.Tracks {
		unit := float64(maxUnitAttempts)
		if t.Rate > 0 {
			unit = math.Min(1/(t.Rate*float64(sizes[t.Group])), maxUnitAttempts)
		}
		w.unit[name] = unit
		w.mastery[name] = t.Group == Mastery
	}
	for _, name := range file.Excluded {
		w.excluded[name] = true
	}
	return w, nil
}

// Points scores one attempt; an unknown track, an unknown difficulty or an impossible gain is an error.
func (w Weights) Points(gains map[string]int64, difficulty Difficulty) (int64, error) {
	factor, ok := difficultyFactor[difficulty]
	if !ok {
		return 0, fmt.Errorf("unknown difficulty %q", difficulty)
	}
	var volume, mastery float64
	for track, gain := range gains {
		if gain < 0 || gain > maxGain {
			return 0, fmt.Errorf("track %s: gain %d out of range", track, gain)
		}
		if w.excluded[track] {
			continue
		}
		unit, ok := w.unit[track]
		if !ok {
			return 0, fmt.Errorf("unknown track %q", track)
		}
		if w.mastery[track] {
			mastery += float64(gain) * unit
		} else {
			volume += float64(gain) * unit
		}
	}
	return int64(math.Round((volume + mastery*factor) * pointsPerAttempt)), nil
}

// Version is stored with each attempt: its points can be told apart from points of other weights.
func (w Weights) Version() int {
	return w.version
}
