//! The two model files that find a face and its eyelids. They are downloaded
//! the first time blinks are counted, and checked against a fixed checksum.

use sha2::{Digest as _, Sha256};
use std::{
    fs::{self, File},
    io::{self, Read, Write as _},
    path::Path,
    sync::{Arc, Mutex, Weak},
    time::Duration,
};
use ureq::{
    Agent,
    tls::{RootCerts, TlsConfig},
};

/// Longest wait for a connection, an answer, or the next piece of a file.
const TIMEOUT: Duration = Duration::from_secs(30);
/// One at a time: they write the same files.
static DOWNLOADING: Mutex<()> = Mutex::new(());

/// Where they are, in Blink's data folder.
pub const FOLDER: &str = "models";
/// The files that face.rs loads.
pub const FINDER: &str = "face_detection_yunet_2026may.onnx";
pub const MESH: &str = "face_landmarks.onnx";

struct Model {
    file: &'static str,
    url: &'static str,
    size: u64,
    sha256: &'static str,
}

const MODELS: [Model; 2] = [
    Model {
        file: FINDER,
        url: "https://github.com/opencv/opencv_zoo/raw/26cc381e4d2594bb9f47a26eb8fd96c94a13660d/models/face_detection_yunet/face_detection_yunet_2026may.onnx",
        size: 229_738,
        sha256: "ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0",
    },
    Model {
        file: MESH,
        url: "https://huggingface.co/fernandotonon/QtMeshEditor-facemesh-onnx/resolve/32714088ed9830a98df6ee653ad406a3b83ef014/face_landmarks.onnx",
        size: 4_920_979,
        sha256: "d16e5a55e6a480284d468ee32469692464049518c311662ab3956681de31e3e9",
    },
];

/// Whether all files are in `folder`, without reading them: a file gets its
/// name only after it was checked.
pub fn there(folder: &Path) -> bool {
    MODELS.iter().all(|model| fs::metadata(folder.join(model.file)).is_ok_and(|file| file.len() == model.size))
}

/// Whether all files are in `folder` and undamaged.
pub fn complete(folder: &Path) -> bool {
    MODELS.iter().all(|model| model.is_right(&folder.join(model.file)))
}

/// Downloads the files that are missing. Gives up when `wanted` is gone. The
/// error is a sentence for the settings window.
pub fn download(folder: &Path, wanted: &Weak<()>) -> Result<(), String> {
    let _one = DOWNLOADING.lock().unwrap();
    fs::create_dir_all(folder).map_err(not_saved)?;
    let agent = agent();
    for model in &MODELS {
        if !model.is_right(&folder.join(model.file)) {
            log::info!("downloading {}", model.url);
            model.fetch(&agent, folder, wanted)?;
        }
    }
    Ok(())
}

#[expect(deprecated, reason = "it lacks post-quantum secrecy, which a public file doesn't need; the other choice is much bigger")]
fn agent() -> Agent {
    let tls = TlsConfig::builder()
        .root_certs(RootCerts::WebPki)
        .unversioned_rustls_crypto_provider(Arc::new(rustls::crypto::ring::default_provider()))
        .build();
    Agent::config_builder()
        .tls_config(tls)
        .timeout_resolve(Some(TIMEOUT))
        .timeout_connect(Some(TIMEOUT))
        .timeout_recv_response(Some(TIMEOUT))
        .timeout_per_read(Some(TIMEOUT))
        .build()
        .into()
}

fn not_saved(e: io::Error) -> String {
    format!("The face model could not be saved ({e}).")
}

fn not_downloaded(e: impl std::fmt::Display) -> String {
    format!("The face model could not be downloaded ({e}).")
}

impl Model {
    fn is_right(&self, file: &Path) -> bool {
        fs::read(file).is_ok_and(|data| format!("{:x}", Sha256::digest(data)) == self.sha256)
    }

    /// The file gets its name only once it is whole and checked.
    fn fetch(&self, agent: &Agent, folder: &Path, wanted: &Weak<()>) -> Result<(), String> {
        let part = folder.join(format!("{}.part", self.file));
        let result = self.fetch_to(&part, agent, wanted).and_then(|()| fs::rename(&part, folder.join(self.file)).map_err(not_saved));
        if result.is_err() {
            let _ = fs::remove_file(&part);
        }
        result
    }

    fn fetch_to(&self, part: &Path, agent: &Agent, wanted: &Weak<()>) -> Result<(), String> {
        let answer = agent.get(self.url).call().map_err(not_downloaded)?;
        // One byte more than expected is enough to see that it's another file.
        let mut body = answer.into_body().into_reader().take(self.size + 1);
        let mut file = File::create(part).map_err(not_saved)?;
        let mut piece = vec![0; 64 * 1024];
        loop {
            if wanted.strong_count() == 0 {
                return Err("The download was stopped.".into());
            }
            let length = body.read(&mut piece).map_err(not_downloaded)?;
            if length == 0 {
                break;
            }
            file.write_all(&piece[..length]).map_err(not_saved)?;
        }
        if !self.is_right(part) {
            return Err("The downloaded face model is damaged or not the right file.".into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    /// Answers one request with `body`, and fetches it as a model of 5 bytes, "model".
    fn fetch(name: &str, body: &'static str, wanted: &Weak<()>) -> (Result<(), String>, Vec<String>) {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", server.local_addr().unwrap()).leak();
        let answer = std::thread::spawn(move || {
            let (mut client, _) = server.accept().unwrap();
            let _ = client.read(&mut [0; 4096]);
            let _ = write!(client, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
        });
        let folder = std::env::temp_dir().join(format!("blink-test-model-{name}-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let sha256 = "9372c470eeadd5ecd9c3c74c2b3cb633f8e2f2fad799250a0f70d652b6b825e4";
        let model = Model { file: "a.onnx", url, size: 5, sha256 };
        let result = model.fetch(&agent(), &folder, wanted);
        answer.join().unwrap();
        assert_eq!(result.is_ok(), model.is_right(&folder.join(model.file)));
        let files = fs::read_dir(&folder).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        fs::remove_dir_all(folder).unwrap();
        (result, files)
    }

    #[test]
    fn only_the_right_file_is_kept() {
        let wanted = Arc::new(());
        assert_eq!(fetch("right", "model", &Arc::downgrade(&wanted)), (Ok(()), vec!["a.onnx".into()]));
        for (name, body) in [("wrong", "modem"), ("short", "mode"), ("long", "model and more")] {
            let (result, files) = fetch(name, body, &Arc::downgrade(&wanted));
            assert!(result.unwrap_err().contains("not the right file") && files.is_empty(), "{name}");
        }
    }

    #[test]
    fn a_download_that_is_not_wanted_leaves_nothing() {
        let (result, files) = fetch("stopped", "model", &Weak::new());
        assert!(result.unwrap_err().contains("stopped") && files.is_empty());
    }
}
