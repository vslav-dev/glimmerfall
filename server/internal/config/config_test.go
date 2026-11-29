package config

import "testing"

func TestLoad(t *testing.T) {
	tests := []struct {
		name    string
		env     map[string]string
		want    Config
		wantErr bool
	}{
		{
			name: "defaults",
			env:  map[string]string{"GF_DATA_DIR": "/data"},
			want: Config{Addr: "127.0.0.1:3100", DataDir: "/data", RotateBytes: 100_000_000, BackupKeep: 7},
		},
		{
			name: "all set",
			env:  map[string]string{"GF_ADDR": ":8080", "GF_DATA_DIR": "/d", "GF_TELEMETRY_ROTATE_MB": "5", "GF_BACKUP_KEEP": "3"},
			want: Config{Addr: ":8080", DataDir: "/d", RotateBytes: 5_000_000, BackupKeep: 3},
		},
		{name: "no data dir", env: map[string]string{}, wantErr: true},
		{name: "bad rotate", env: map[string]string{"GF_DATA_DIR": "/d", "GF_TELEMETRY_ROTATE_MB": "0"}, wantErr: true},
		{name: "bad keep", env: map[string]string{"GF_DATA_DIR": "/d", "GF_BACKUP_KEEP": "x"}, wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := Load(func(k string) string { return tt.env[k] })
			if (err != nil) != tt.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tt.wantErr)
			}
			if got != tt.want {
				t.Fatalf("got %+v, want %+v", got, tt.want)
			}
		})
	}
}
